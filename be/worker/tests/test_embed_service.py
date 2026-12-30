"""검색 모델은 검색하는 동안에만 올라와 있다 (`embed_service.py`)."""

import json
import os
import socket
import subprocess
import sys
import textwrap
import threading
import time
import types
import urllib.error
import urllib.request
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from localscribe_worker import embed_service
from localscribe_worker.embed_service import OnDemand


def _until(check, seconds=5.0):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if value := check():
            return value
        time.sleep(0.01)
    raise AssertionError("시간 안에 되지 않았다")


def test_the_first_use_starts_loading_and_does_not_wait():
    gate, built = threading.Event(), []
    model = OnDemand(lambda: gate.wait(5) and built.append(1) or "model", lambda: None, 60)
    assert model.get() is None
    assert model.get() is None  # 올리는 중에 또 물어도 두 번 올리지 않는다
    gate.set()
    assert _until(model.get) == "model"
    assert built == [1]


def test_a_failed_load_is_tried_again():
    tries = []

    def build():
        tries.append(1)
        if len(tries) == 1:
            raise OSError("파일을 읽지 못했다")
        return "model"

    hook, threading.excepthook = threading.excepthook, lambda args: None
    try:
        assert _until(OnDemand(build, lambda: None, 60).get) == "model"
    finally:
        threading.excepthook = hook
    assert len(tries) == 2


def test_it_is_released_only_after_nobody_asked_for_a_while():
    released = []
    model = OnDemand(lambda: "model", lambda: released.append(time.monotonic()), 0.3)
    model.load()
    for _ in range(5):
        time.sleep(0.1)
        assert model.get() == "model"
        last = time.monotonic()
    assert released == []
    assert _until(lambda: released)[0] - last >= 0.25


def test_embed_says_the_model_is_loading_and_then_answers(monkeypatch):
    settings = SimpleNamespace(search_embedding_model="m", search_embedding_dim=2)
    embedder = SimpleNamespace(embed_texts=lambda texts: [[1.0, 2.0] for _ in texts])
    monkeypatch.setattr(embed_service, "_settings", lambda: settings)
    monkeypatch.setattr(embed_service, "_embedder", OnDemand(lambda: embedder, lambda: None, 60))
    client = TestClient(embed_service.app, base_url="http://127.0.0.1:8100")

    def ask():
        return client.post("/embed", json={"texts": ["배포 일정"]})

    # 상태를 묻는 것만으로는 올라오지 않는다 — 앱이 30초마다 묻는다
    assert client.get("/health").json() == {"status": "ok", "model": "m", "dimension": 2}
    assert ask().status_code == 503
    answer = _until(lambda: (r := ask()).status_code == 200 and r)
    assert answer.json() == {"model": "m", "dimension": 2, "vectors": [[1.0, 2.0]]}


@pytest.mark.parametrize("downloaded", [True, False])
def test_only_a_new_install_loads_at_the_start(monkeypatch, downloaded):
    # 처음 설치한 맥에서는 받기가 끝나야 준비된 것이고, 그 뒤로는 검색할 때까지 올리지 않는다.
    order = []
    settings = SimpleNamespace(
        embed_service_host="127.0.0.1", embed_service_port=0, search_embedding_model="m"
    )
    monkeypatch.setattr(embed_service, "_settings", lambda: settings)
    monkeypatch.setattr(embed_service, "_downloaded", lambda model: downloaded)
    monkeypatch.setattr(embed_service.console, "install_logging", lambda level: None)
    monkeypatch.setattr(embed_service._embedder, "load", lambda: order.append("load"))
    monkeypatch.setattr(embed_service, "_server", None)
    monkeypatch.setattr(embed_service, "_bind_host", None)
    monkeypatch.setattr(embed_service.os, "environ", {})
    monkeypatch.setattr(embed_service.os, "execv", lambda path, argv: order.append("again"))
    uvicorn = types.ModuleType("uvicorn")
    uvicorn.Config = lambda app, host, port: SimpleNamespace(bind_socket=socket.socket)
    uvicorn.Server = lambda config: SimpleNamespace(run=lambda sockets: order.append("serve"))
    monkeypatch.setitem(sys.modules, "uvicorn", uvicorn)
    embed_service.main()
    os.close(int(embed_service.os.environ[embed_service._LISTENER_FD]))
    assert order == [*([] if downloaded else ["load"]), "serve", "again"]


def test_starting_over_keeps_the_process_and_the_port(tmp_path):
    """진짜 프로세스로 본다. 새로 시작하는 동안 온 요청은 거절되지 않고 기다렸다가 답을 받는다."""
    pytest.importorskip("uvicorn")
    code = """
    from types import SimpleNamespace
    from localscribe_worker import embed_service as e
    from localscribe_worker.models import registry
    fake = SimpleNamespace(embed_texts=lambda texts: [[0.0] * 1024 for _ in texts])
    registry.build_text_embedder = lambda settings: fake
    e._downloaded = lambda model: True
    e._embedder._idle_seconds = 0.5
    e.main()
    """
    env = {
        **os.environ,
        "DATABASE_URL": "postgresql://unused",
        "LENS_LLM_BASE_URL": "http://127.0.0.1:1/v1",
        "STORAGE_ROOT": str(tmp_path),
        "LOCALSCRIBE_SHARED_STATE": "off",
        "EMBED_SERVICE_PORT": "58123",
    }
    out = open(tmp_path / "log", "wb")
    proc = subprocess.Popen(
        [sys.executable, "-c", textwrap.dedent(code)], env=env, stdout=out, stderr=out
    )

    def call(path, body=None):
        request = urllib.request.Request(
            f"http://127.0.0.1:58123{path}",
            data=body and json.dumps(body).encode(),
            headers={"content-type": "application/json"},
        )
        try:
            with urllib.request.urlopen(request, timeout=5) as r:
                return r.status
        except urllib.error.HTTPError as e:
            return e.code

    def log():
        return (tmp_path / "log").read_text()

    def up():
        assert proc.poll() is None, log()
        try:
            return call("/health") == 200
        except OSError:
            return False

    def answers():
        try:
            return call("/health") == 200
        except OSError as e:  # 닫는 순간에 걸린 요청은 끊길 수 있다. 거절되면 안 된다.
            return isinstance(getattr(e, "reason", e), ConnectionResetError)

    try:
        _until(up, 30)
        for _ in range(2):
            assert call("/embed", {"texts": ["가"]}) == 503
            _until(lambda: call("/embed", {"texts": ["가"]}) == 200)
            seen = log().count("starting over")
            while log().count("starting over") == seen:
                assert answers()
            assert call("/health") == 200  # 새로 뜬 프로세스가 답한다
        assert proc.poll() is None
    finally:
        proc.terminate()
        proc.wait(10)
        out.close()
