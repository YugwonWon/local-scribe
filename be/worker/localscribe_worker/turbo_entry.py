"""turbo-fieldfare 서버 앞에 서는 얇은 다리. `llm_entry`(mlx_lm)와 같은 자리에서 같은 약속을 지킨다.

`llm_server.managed_llm_server`가 띄운다
(`python -m localscribe_worker.turbo_entry --run-id=… --model … --host … --port …`).
엔진을 자식으로 띄우고, 요청과 답을 그대로 흘려보내면서 다섯 가지만 맞춘다.

1. 엔진은 모르는 항목을 400으로 거절한다 → mlx_lm만 읽는 항목을 뺀다.
2. 엔진의 기본 온도는 0.2다 → 다른 모델과 같이 0으로 맞춘다.
3. 읽는 동안 엔진이 보내는 신호를 mlx_lm.server의 모양으로 바꾼다. 클라이언트는 그것으로 진행률을
   재고(`llm_answer.AnswerProgress`), 무응답 제한에도 걸리지 않는다.
4. 엔진이 읽을 수 있는 길이는 켤 때 정해지고 길수록 메모리를 더 쓴다 → 작게 켜 두었다가, 회의가
   그보다 길면 맞는 크기로 다시 켠다.
5. 엔진의 신호는 답이 멈춰도 계속 온다 → 읽지도 쓰지도 않으면 엔진을 다시 켜고 실패로 알린다.

이 프로세스가 강제 종료돼도 엔진은 남지 않는다 (`turbo.engine_env`).
"""

from __future__ import annotations

import argparse
import json
import logging
import re
import signal
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx

from . import browser_guard
from .models import turbo
from .runtime_report import RUN_ID_PREFIX, runtime_facts

log = logging.getLogger("localscribe_worker")

# 엔진이 받는 길이(토큰). 답을 한 번 한 뒤의 메모리는 16K에서 2.3 GB, 64K에서 3.3 GB, 128K에서
# 4.6 GB다(실측). 68분짜리 한국어 회의가 2만 2천 토큰이다.
CONTEXTS = (16_384, 32_768, 65_536, 98_304, 131_072, 196_608, 262_144)
# 글자 하나의 토큰 수. 한국어 회의에서 0.49~0.59였다. 중국어(0.66)는 _ROOM_SHARE가 메운다.
_TOKENS_PER_CHAR = 0.6
# 요약의 답과, 이어 묻는 질문과 그 답이 들어갈 자리. 긴 회의는 답도 길어서 읽는 양에 비례해 더 둔다.
_ROOM = 5_000
_ROOM_SHARE = 0.1
_ANSWER_ROOM = 2_000
_READY_POLL_SECONDS = 0.3
_START_SECONDS = 180.0
_STOP_SECONDS = 10.0
# 엔진은 읽는 동안 5초마다 신호를 보내고 쓰는 동안은 글자를 보낸다. 죽으면 연결이 끊긴다.
_SILENCE_SECONDS = 60.0
# 읽은 양은 256토큰마다 늘어난다. 느린 Mac에서도 20초쯤이고, GPU를 나눠 써도 5분은 넘지 않는다.
_STUCK_SECONDS = 300.0
_DROPPED_FIELDS = ("reasoning_effort", "chat_template_kwargs")
# 읽는 동안의 신호 (desktop/scripts/llm/PrefillProgress.swift)
_READING = re.compile(r": ping (\d+/\d+)")


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def engine_request(body: dict) -> dict:
    """클라이언트의 요청을 엔진이 받는 모양으로 바꾼다."""
    out = {k: v for k, v in body.items() if k not in _DROPPED_FIELDS and v is not None}
    out.setdefault("temperature", 0)
    return out


def context_for(messages: list[dict], current: int) -> int:
    """이 요청이 들어가는 크기. 지금 크기로 되면 그대로 둔다."""
    tokens = sum(len(m.get("content") or "") for m in messages) * _TOKENS_PER_CHAR
    if any(m.get("role") == "assistant" for m in messages):
        # 이어 묻는 요청이다. 다시 켜면 읽어 둔 전사를 잃으므로 답할 자리만 있으면 그대로 간다.
        needed = tokens + _ANSWER_ROOM
    else:
        needed = tokens * (1 + _ROOM_SHARE) + _ROOM
    return max(current, next((c for c in CONTEXTS if c >= needed), CONTEXTS[-1]))


class Engine:
    """엔진 프로세스 하나와 그 주소."""

    def __init__(self, model: str, context: int, *, popen=subprocess.Popen) -> None:
        turbo.ensure_receipt()
        self._model, self._popen = model, popen
        self._replacing = threading.Lock()
        self._spawn(context)

    def _spawn(self, context: int) -> None:
        self.context = context
        self.port = _free_port()
        self.base_url = f"http://127.0.0.1:{self.port}/v1"
        self.proc = self._popen(
            [
                turbo.engine_binary(turbo.SERVER_BIN),
                "--model",
                turbo.model_dir(),
                "--model-id",
                self._model,
                "--port",
                str(self.port),
                "--max-context",
                str(context),
                "--prefill-chunk-tokens",
                "auto",
            ],
            stdout=subprocess.DEVNULL,
            env=turbo.engine_env(),
        )

    def make_room(self, messages: list[dict]) -> None:
        """요청이 지금 크기에 안 들어가면 맞는 크기로 다시 켠다. 2~3초 걸린다."""
        context = context_for(messages, self.context)
        if context != self.context:
            self.restart(context)

    def restart(self, context: int | None = None) -> None:
        context = context or self.context
        log.info("starting the engine again with a %d-token context", context)
        with self._replacing:
            self.stop()
            self._spawn(context)
            self.wait_ready()

    def wait(self) -> None:
        """엔진이 스스로 끝날 때까지 기다린다. 다시 켜는 것은 끝난 것이 아니다."""
        while True:
            proc = self.proc
            proc.wait()
            with self._replacing:
                if proc is self.proc:
                    return

    def wait_ready(self, timeout_seconds: float = _START_SECONDS) -> None:
        deadline = time.monotonic() + timeout_seconds
        while time.monotonic() < deadline:
            code = self.proc.poll()
            if code is not None:
                raise RuntimeError(f"turbo-fieldfare exited with code {code} while loading")
            try:
                httpx.get(f"{self.base_url}/models", timeout=5).raise_for_status()
                return
            except httpx.HTTPError:
                time.sleep(_READY_POLL_SECONDS)
        raise RuntimeError(f"turbo-fieldfare did not become ready in {timeout_seconds:.0f}s")

    def stop(self) -> None:
        if self.proc.poll() is not None:
            return
        self.proc.terminate()
        try:
            self.proc.wait(timeout=_STOP_SECONDS)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()


class _Stuck(RuntimeError):
    """엔진이 신호만 보내고 나아가지 않는다."""


class _Watch:
    """엔진이 보내는 줄마다 부른다. 읽은 양이 늘거나 글자가 와야 나아간 것이다."""

    def __init__(self) -> None:
        self._moved = time.monotonic()
        self._read: str | None = None

    def __call__(self, line: str, read: str | None) -> None:
        now = time.monotonic()
        if line.startswith("data:") or (read and read != self._read):
            self._moved, self._read = now, read or self._read
        elif now - self._moved > _STUCK_SECONDS:
            raise _Stuck(f"no progress for {_STUCK_SECONDS:.0f}s")


def make_handler(engine, model: str, bind_host: str):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *args) -> None:  # 요청 줄은 남기지 않는다
            pass

        def _json(self, status: int, payload: dict) -> None:
            data = json.dumps(payload, ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _refused(self) -> bool:
            reason = browser_guard.rejection(self.headers.get, bind_host)
            if reason is None:
                return False
            self.close_connection = True  # 안 읽은 본문이 다음 요청으로 읽히지 않게
            self._json(403, {"error": reason})
            return True

        def do_GET(self) -> None:
            if self._refused():
                return
            if self.path.rstrip("/") == "/v1/models":
                self._json(200, {"object": "list", "data": [{"id": model, "object": "model"}]})
            else:
                self._json(404, {"error": "not found"})

        def do_POST(self) -> None:
            if self._refused():
                return
            raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
            if self.path.rstrip("/") != "/v1/chat/completions":
                self._json(404, {"error": "not found"})
                return
            try:
                body = json.loads(raw)
                if not isinstance(body, dict):
                    raise ValueError("body must be an object")
            except ValueError as exc:
                self._json(400, {"error": str(exc)})
                return
            self._relay(engine_request(body))

        def _relay(self, request: dict) -> None:
            """답을 오는 대로 흘려보낸다.

            엔진이 거절하면 그 상태 코드로 답한다. 답하던 중에 난 오류는 연결을 끊어 알린다 —
            클라이언트는 다시 시도할 실패로 본다. 클라이언트가 먼저 끊으면 엔진도 멈춘다.
            """
            self.close_connection = True  # 요청마다 새로 연결한다
            started = False
            try:
                engine.make_room(request.get("messages") or [])
                with (
                    httpx.Client(timeout=httpx.Timeout(10.0, read=_SILENCE_SECONDS)) as client,
                    client.stream("POST", f"{engine.base_url}/chat/completions", json=request) as r,
                ):
                    if r.status_code >= 400:
                        r.read()
                        self._json(r.status_code, {"error": r.text})
                        return
                    self.send_response(200)
                    self.send_header("Content-Type", r.headers["content-type"])
                    self.send_header("Transfer-Encoding", "chunked")
                    self.end_headers()
                    started = True
                    watch = _Watch()
                    for line in r.iter_lines():
                        if line.startswith('data: {"error"'):
                            raise RuntimeError(line)
                        reading = _READING.fullmatch(line)
                        watch(line, reading and reading[1])
                        if reading:
                            line = f": keepalive {reading[1]}"
                        self._chunk(f"{line}\n")
                    self.wfile.write(b"0\r\n\r\n")
            except OSError:
                log.info("the client left before the end of the answer")
            except (httpx.HTTPError, RuntimeError) as exc:
                log.warning("the engine failed: %s", exc)
                if isinstance(exc, (_Stuck, httpx.ReadTimeout)):
                    engine.restart()  # 멈춘 엔진은 다음 요청도 받지 못한다
                if not started:
                    self._json(502, {"error": str(exc)})

        def _chunk(self, text: str) -> None:
            data = text.encode()
            self.wfile.write(f"{len(data):x}\r\n".encode() + data + b"\r\n")
            self.wfile.flush()

    return Handler


def main() -> None:
    logging.basicConfig(level=logging.INFO, stream=sys.stderr, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser(prog="localscribe_worker.turbo_entry")
    parser.add_argument("--model", required=True)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, required=True)
    # mlx_lm의 옵션이다. 이 엔진은 원래 추론을 끈 채 답하므로 받기만 한다.
    parser.add_argument("--chat-template-args")
    args = parser.parse_args([a for a in sys.argv[1:] if not a.startswith(RUN_ID_PREFIX)])
    print(f"runtime {json.dumps(runtime_facts())}", file=sys.stderr, flush=True)

    engine = Engine(args.model, CONTEXTS[0])

    def _quit(*_args) -> None:
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, _quit)
    signal.signal(signal.SIGINT, _quit)
    try:
        engine.wait_ready()
        # 엔진이 준비된 뒤에 연다 — 부모는 이 주소가 응답하면 준비가 끝난 것으로 본다.
        server = ThreadingHTTPServer(
            (args.host, args.port), make_handler(engine, args.model, args.host)
        )
        server.daemon_threads = True

        # 엔진이 중간에 죽으면 함께 끝난다. 남아 있으면 모든 요청이 실패만 한다.
        def _follow_engine() -> None:
            engine.wait()
            server.shutdown()

        threading.Thread(target=_follow_engine, daemon=True).start()
        server.serve_forever()
    finally:
        engine.stop()


if __name__ == "__main__":
    main()
