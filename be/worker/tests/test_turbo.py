"""turbo-fieldfare 모델 설치 (`models/turbo.py`). 받기 프로그램은 같은 말을 하는 가짜로 바꾼다."""

import json
import os
import sys
import textwrap

import pytest

from localscribe_worker import errors, llm_server
from localscribe_worker.contracts import ModelJobPayload
from localscribe_worker.db import core
from localscribe_worker.models import cache_scan, downloads, specs, turbo
from localscribe_worker.pipeline import model_jobs
from tests.conftest import seed_job

# 진짜 받기 프로그램과 같은 진행 줄을 쓰고, 다 되면 `.partial`을 최종 이름으로 바꾼다.
FAKE_INSTALLER = textwrap.dedent(
    """\
    #!{python}
    import json, os, sys, time
    args = sys.argv[1:]
    with open(os.environ["FAKE_LOG"], "a") as f:
        f.write(json.dumps([args, os.environ.get("TURBO_FIELDFARE_PARENT_PID")]) + chr(10))
    if "--verify-install" in args:
        path = args[args.index("--input-gturbo") + 1]
        json.dump({{"modelDirectoryPath": path}}, open(path + "/verified-install.json", "w"))
        sys.exit(int(os.environ.get("FAKE_EXIT", "0")))
    out = args[args.index("--output") + 1]
    partial = out + ".partial"
    os.makedirs(partial, exist_ok=True)
    open(out + ".resume.json", "w").write("{{}}")
    say = lambda s: print(s, file=sys.stderr, flush=True)
    say("[install] reading source metadata")
    say("[install] 512.0 MiB of 13.6 GiB (3%)")
    if os.environ.get("FAKE_HANG"):
        time.sleep(60)
    if os.environ.get("FAKE_EXIT"):
        say("install failed: " + os.environ.get("FAKE_ERROR", "the network went away"))
        sys.exit(int(os.environ["FAKE_EXIT"]))
    say("[install] 13.6 GiB of 13.6 GiB (100%)")
    for rel in {required!r}:
        os.makedirs(os.path.dirname(os.path.join(partial, rel)), exist_ok=True)
        open(os.path.join(partial, rel), "w").write("{{}}")
    os.rename(partial, out)
    os.remove(out + ".resume.json")
    """
)


class Report:
    def __init__(self):
        self.done, self.total, self.touched = 0, None, 0

    def progress(self, n, total=None):
        self.done += n
        self.total = total

    def touch(self):
        self.touched += 1


@pytest.fixture
def engine(tmp_path, monkeypatch):
    folder = tmp_path / "llm"
    folder.mkdir()
    installer = folder / turbo.INSTALLER_BIN
    script = FAKE_INSTALLER.format(python=sys.executable, required=specs.TURBO_REQUIRED)
    installer.write_text(script)
    installer.chmod(0o755)
    monkeypatch.setenv("TURBO_FIELDFARE_DIR", str(folder))
    monkeypatch.setenv("HF_HUB_CACHE", str(tmp_path / "hub"))
    monkeypatch.setenv("FAKE_LOG", str(tmp_path / "calls.jsonl"))
    monkeypatch.setattr(turbo, "unsupported_reason", lambda: None)
    monkeypatch.setattr(turbo, "_POLL_SECONDS", 0.02)
    monkeypatch.setattr(turbo.disk, "check_free_space", lambda *a, **k: None)
    return tmp_path


def _calls(engine):
    return [json.loads(line) for line in (engine / "calls.jsonl").read_text().splitlines()]


def _install(**kw):
    report = Report()
    turbo.install(report, **{"stall_seconds": 30, **kw})
    return report


def test_install_reports_progress_and_lands_in_the_hub_cache_layout(engine):
    report = _install()
    assert turbo.is_installed()
    assert report.done == report.total == int(13.6 * 1024**3)
    # 다른 모델과 같은 스캔이 이 모델을 "받음"으로 본다 — 이 모델만의 화면이나 코드가 없다.
    scan = cache_scan.scan_cache(str(engine / "hub"), specs.specs_by_repo())
    assert scan[specs.TURBO_SUMMARY_MODEL].complete is True
    # 이 프로세스가 강제 종료되면 받기 프로그램도 끝난다.
    assert _calls(engine)[0][1] == str(os.getpid())


def test_install_does_nothing_when_the_model_is_there(engine):
    _install()
    _install()
    assert len(_calls(engine)) == 1


def test_an_interrupted_install_resumes_and_half_a_state_starts_over(engine, monkeypatch):
    monkeypatch.setenv("FAKE_EXIT", "1")
    with pytest.raises(errors.WorkerError) as e:
        _install()
    assert (e.value.code, e.value.kind) == (
        errors.MODEL_DOWNLOAD_FAILED,
        errors.ErrorKind.TRANSIENT,
    )
    assert "the network went away" in e.value.message

    # 받던 폴더와 기록이 함께 있으면 이어받는다.
    with pytest.raises(errors.WorkerError):
        _install()
    assert "--resume" in _calls(engine)[1][0]

    # 하나만 남으면 받기 프로그램이 어느 쪽으로도 진행하지 못한다 — 지우고 새로 받는다.
    os.remove(turbo.model_dir() + ".resume.json")
    monkeypatch.delenv("FAKE_EXIT")
    _install()
    assert "--resume" not in _calls(engine)[2][0]
    assert turbo.is_installed()


def test_cancel_stops_the_installer_and_keeps_what_was_downloaded(engine, monkeypatch):
    monkeypatch.setenv("FAKE_HANG", "1")
    partial = turbo.model_dir() + ".partial"
    with pytest.raises(downloads.DownloadCancelled):
        _install(cancel=lambda: os.path.isdir(partial))
    assert os.path.isdir(partial)
    assert not turbo.is_installed()


def test_a_silent_installer_is_stopped(engine, monkeypatch):
    monkeypatch.setenv("FAKE_HANG", "1")
    with pytest.raises(errors.WorkerError) as e:
        _install(stall_seconds=0.5)
    assert e.value.kind is errors.ErrorKind.TRANSIENT


def test_disk_full_is_reported_as_such(engine, monkeypatch):
    monkeypatch.setenv("FAKE_EXIT", "1")
    monkeypatch.setenv("FAKE_ERROR", "No space left on device")

    def _full(path, needed):
        raise errors.WorkerError(errors.DISK_FULL, "full", errors.ErrorKind.PERMANENT)

    calls = iter([lambda *a: None, _full])
    monkeypatch.setattr(turbo.disk, "check_free_space", lambda *a: next(calls)(*a))
    with pytest.raises(errors.WorkerError) as e:
        _install()
    assert e.value.code == errors.DISK_FULL


def test_a_moved_model_folder_is_verified_again_once(engine):
    _install()
    turbo.ensure_receipt()
    turbo.ensure_receipt()
    verified = [args for args, _ in _calls(engine) if "--verify-install" in args]
    assert verified == [["--verify-install", "--input-gturbo", turbo.model_dir()]]


def test_a_damaged_model_says_what_to_do(engine, monkeypatch):
    _install()
    monkeypatch.setenv("FAKE_EXIT", "1")
    os.remove(os.path.join(turbo.model_dir(), "verified-install.json"))
    with pytest.raises(errors.WorkerError, match="다시 다운로드") as e:
        turbo.ensure_receipt()
    assert e.value.kind is errors.ErrorKind.PERMANENT


@pytest.mark.parametrize(
    "release, machine, ok",
    [("26.0", "arm64", True), ("15.7", "arm64", False), ("26.0", "x86_64", False)],
)
def test_needs_apple_silicon_and_macos_26(monkeypatch, release, machine, ok):
    monkeypatch.setattr(turbo.sys, "platform", "darwin")
    monkeypatch.setattr(turbo.platform, "machine", lambda: machine)
    monkeypatch.setattr(turbo.platform, "mac_ver", lambda: (release, ("", "", ""), machine))
    assert (turbo.unsupported_reason() is None) is ok


def test_an_app_without_the_engine_says_to_reinstall(monkeypatch):
    monkeypatch.setattr(turbo, "unsupported_reason", lambda: None)
    monkeypatch.delenv("TURBO_FIELDFARE_DIR", raising=False)
    with pytest.raises(errors.WorkerError, match="다시 설치") as e:
        turbo.engine_binary(turbo.SERVER_BIN)
    assert e.value.kind is errors.ErrorKind.PERMANENT


def test_a_download_in_progress_shows_its_real_size(tmp_path):
    # 받기 프로그램은 자리를 먼저 잡는다. 겉보기 크기(1 GiB)를 "받은 양"으로 세면 안 된다.
    partial = tmp_path / "models--turbo-fieldfare--gemma-4-26b-a4b-it" / "snapshots" / "x.partial"
    partial.mkdir(parents=True)
    with open(partial / "layer.bin", "wb") as f:
        f.truncate(1024**3)
    scan = cache_scan.scan_cache(str(tmp_path), specs.specs_by_repo())
    row = scan[specs.TURBO_SUMMARY_MODEL]
    assert row.complete is False
    assert row.size_bytes < 1024**2


def test_the_download_job_uses_the_installer(engine, conn, monkeypatch):
    monkeypatch.delenv("LOCALSCRIBE_SHARED_STATE", raising=False)
    payload = {"schema_version": 1, "role": "summary", "name": specs.TURBO_SUMMARY_MODEL}
    jid = seed_job(
        conn, type="download_model", payload=payload, status="running", locked_by="w", attempts=1
    )
    job = conn.execute("SELECT * FROM job WHERE id=%s", (jid,)).fetchone()
    try:
        out = model_jobs.run_download_model(
            conn,
            job,
            ModelJobPayload.model_validate(payload),
            worker_id="w",
            hf_token=None,
            snapshot=lambda **kw: pytest.fail("the hub must not be asked for this model"),
        )
        assert out == "committed"
        entry = core.read_model_readiness(conn)["entries"][specs.TURBO_SUMMARY_MODEL]
        assert entry["state"] == "ready"
    finally:
        conn.execute("DELETE FROM app_setting WHERE key=%s", (core.MODEL_READINESS_KEY,))


def test_the_launcher_picks_the_entry_module_by_model():
    turbo_cmd = llm_server._server_command("", specs.TURBO_SUMMARY_MODEL)
    assert turbo_cmd[1:3] == ["-m", "localscribe_worker.turbo_entry"]
    assert "--prompt-cache-size" not in turbo_cmd  # 모르는 인자를 주면 뜨지 않는다
    assert llm_server._server_command("", "mlx-community/Qwen3.5-4B-8bit")[1:3] == [
        "-m",
        "localscribe_worker.llm_entry",
    ]
