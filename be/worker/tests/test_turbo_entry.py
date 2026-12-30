"""turbo-fieldfare 앞의 다리 (`turbo_entry.py`). 엔진 대역에 진짜 클라이언트 둘을 붙여 본다."""

import json
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace

import httpx
import pytest

from localscribe_worker import errors, llm_answer, turbo_entry
from localscribe_worker.lens_client import LensClient
from localscribe_worker.summary_client import SummaryClient

MODEL = "turbo-fieldfare/gemma-4-26b-a4b-it"
SUMMARY = """Topics
- 일정

Segment 1-2 일정
- 금요일로 정함

Overview
일정을 금요일로 정했습니다.
"""
UTTERANCES = [
    {"id": "utt_1", "speaker_name": "가", "text": "금요일 어때요"},
    {"id": "utt_2", "speaker_name": "나", "text": "좋아요"},
]


def words(text, finish="stop"):
    """엔진이 답을 쓰는 모양. 여섯 글자씩 보낸다."""
    for i in range(0, len(text), 6):
        yield "data: " + json.dumps({"choices": [{"delta": {"content": text[i : i + 6]}}]})
    yield "data: " + json.dumps({"choices": [{"delta": {}, "finish_reason": finish}]})
    yield "data: [DONE]"


class EngineStub:
    """진짜 엔진처럼 HTTP로 답하는 대역. `events`의 글은 보내고 숫자만큼은 쉰다."""

    def __init__(self, events, status=200):
        self.events, self.status, self.requests, self.left = list(events), status, [], False
        self.asked = []  # make_room이 받은 대화의 길이
        self.restarts = 0
        stub = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                body = self.rfile.read(int(self.headers["Content-Length"]))
                stub.requests.append(json.loads(body))
                self.send_response(stub.status)
                self.send_header("Content-Type", "text/event-stream")
                self.end_headers()
                try:
                    for event in stub.events:
                        if isinstance(event, float):
                            time.sleep(event)
                        else:
                            self.wfile.write(f"{event}\n\n".encode())
                            self.wfile.flush()
                except OSError:
                    stub.left = True

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True


@pytest.fixture
def serve():
    servers = []

    def start(server):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        servers.append(server)
        return f"http://127.0.0.1:{server.server_port}/v1"

    def _serve(stub):
        def restart():
            stub.restarts += 1

        engine = SimpleNamespace(
            base_url=start(stub.server),
            make_room=lambda messages: stub.asked.append(len(messages)),
            restart=restart,
        )
        handler = turbo_entry.make_handler(engine, MODEL, "127.0.0.1")
        front = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        front.daemon_threads = True
        return start(front)

    yield _serve
    for s in servers:
        s.shutdown()
        s.server_close()


def _summarize(url, timeout=30.0, **kwargs):
    return SummaryClient(url, None, timeout).summarize(
        model=MODEL, utterances=UTTERANCES, output_language="ko", **kwargs
    )


def test_the_summary_client_gets_the_engines_answer(serve):
    out = _summarize(serve(EngineStub(words(SUMMARY))))
    assert out.segments[0].start_utterance_id == "utt_1"
    assert (out.topics, out.overview) == (["일정"], "일정을 금요일로 정했습니다.")


def test_the_lens_client_gets_the_engines_answer(serve):
    client = LensClient(serve(EngineStub(words("NONE"))), None, 30.0, 8192)
    assert client.extract(model=MODEL, utterances=UTTERANCES, output_language="ko") == []


def test_a_long_reading_outlives_the_clients_read_timeout(serve, monkeypatch):
    # 다 읽기까지 클라이언트의 무응답 제한보다 오래 걸려도 엔진의 신호가 연결을 살려 둔다.
    # 조금씩이라도 읽고 있으면 멈춘 것이 아니다.
    monkeypatch.setattr(turbo_entry, "_STUCK_SECONDS", 0.5)
    stub = EngineStub(
        [*(x for i in range(12) for x in (0.1, f": ping {i}00/1200")), *words(SUMMARY)]
    )
    assert _summarize(serve(stub), timeout=0.5).topics
    assert stub.restarts == 0


@pytest.mark.parametrize("written", [[], list(words(SUMMARY))[:3]])
def test_an_engine_that_stops_moving_is_started_again(serve, monkeypatch, written):
    # 실제로 겪었다: 엔진이 답을 쓰다 잠들어도 신호는 계속 와서, 요약이 끝없이 돌고 있었다
    monkeypatch.setattr(turbo_entry, "_STUCK_SECONDS", 0.3)
    signals = [x for _ in range(100) for x in (0.05, ": ping 9/9")]
    stub = EngineStub([": ping 1/9", *written, *signals])
    with pytest.raises(errors.WorkerError) as e:
        _summarize(serve(stub))
    assert e.value.kind is errors.ErrorKind.TRANSIENT
    assert stub.restarts == 1


def test_a_silent_engine_is_started_again(serve, monkeypatch):
    monkeypatch.setattr(turbo_entry, "_SILENCE_SECONDS", 0.2)
    stub = EngineStub([": ping 1/9", 1.0])
    with pytest.raises(errors.WorkerError):
        _summarize(serve(stub))
    assert stub.restarts == 1


def test_the_client_hears_how_far_the_engine_is(serve, monkeypatch):
    monkeypatch.setattr(llm_answer, "_MIN_INTERVAL_SECONDS", 0)
    heard = []
    events = [": ping 100/1000", ": ping 900/1000", *words(SUMMARY)]
    _summarize(serve(EngineStub(events)), on_progress=heard.append)
    assert heard == sorted(heard)
    # 1,000토큰을 읽는 몫은 1000 / (1000 + 5 × 답의 어림)
    assert heard[0] < 5 < heard[1] < 30 < heard[-1]


def test_a_length_limit_reaches_the_client(serve):
    with pytest.raises(errors.WorkerError) as e:
        _summarize(serve(EngineStub(words("Topics", finish="length"))))
    assert e.value.code == errors.LLM_INVALID_RESPONSE


def test_a_refused_request_keeps_its_status(serve):
    stub = EngineStub(['{"error": {"code": "context_length_exceeded"}}'], status=400)
    with pytest.raises(errors.WorkerError) as e:
        _summarize(serve(stub))
    assert e.value.kind is errors.ErrorKind.PERMANENT


@pytest.mark.parametrize(
    "ending",
    [
        # 엔진이 스스로 알리는 실패 (HTTPServer.swift의 finishStreamWithError)
        ['data: {"error":{"message":"generation failed"}}', "data: [DONE]"],
        [],  # 엔진이 죽어 연결이 끊겼다
    ],
)
def test_a_failure_in_the_middle_can_be_retried(serve, ending):
    with pytest.raises(errors.WorkerError) as e:
        _summarize(serve(EngineStub([": ping 1/9", *ending])))
    assert e.value.kind is errors.ErrorKind.TRANSIENT


def test_the_engine_stops_when_the_client_leaves(serve):
    stub = EngineStub([x for _ in range(100) for x in (0.02, ": ping 1/9")])
    with (
        httpx.Client() as client,
        client.stream("POST", serve(stub) + "/chat/completions", json={"stream": True}) as r,
    ):
        next(r.iter_lines())
    deadline = time.monotonic() + 5
    while not stub.left and time.monotonic() < deadline:
        time.sleep(0.02)
    assert stub.left


def test_browser_pages_cannot_use_it(serve):
    stub = EngineStub([])
    url = serve(stub)
    r = httpx.post(url + "/chat/completions", json={}, headers={"Origin": "https://evil.example"})
    assert (r.status_code, stub.requests) == (403, [])
    assert httpx.get(url + "/models").json()["data"][0]["id"] == MODEL


def test_the_engine_gets_only_fields_it_accepts(serve):
    stub = EngineStub(words(SUMMARY))
    _summarize(serve(stub))
    assert set(stub.requests[0]) == {"model", "messages", "max_tokens", "temperature", "stream"}
    assert stub.requests[0]["temperature"] == 0


def test_the_clients_own_temperature_is_kept():
    assert turbo_entry.engine_request({"temperature": 0.3}) == {"temperature": 0.3}


def _meeting(chars):
    return [{"role": "system", "content": "가" * 2_000}, {"role": "user", "content": "가" * chars}]


@pytest.mark.parametrize(
    ("chars", "context"),
    [(3_700, 16_384), (37_000, 32_768), (110_000, 98_304), (1_000_000, 262_144)],
)  # 7분, 68분, 200분, 엔진의 한계를 넘는 길이
def test_the_engine_is_sized_for_the_meeting(chars, context):
    assert turbo_entry.context_for(_meeting(chars), 16_384) == context


def test_a_follow_up_keeps_the_engine_that_has_read_the_transcript():
    first = _meeting(15_000)
    assert turbo_entry.context_for(first, 16_384) == 16_384
    answer = {"role": "assistant", "content": "나" * 2_500}
    after = [*first, answer, {"role": "user", "content": "다" * 2_500}]
    assert turbo_entry.context_for(after, 16_384) == 16_384
    # 새 회의라면 같은 길이에 더 큰 자리를 준다. 답할 자리도 없으면 이어 묻는 요청도 다시 켠다.
    assert turbo_entry.context_for(_meeting(20_000), 16_384) == 32_768
    assert turbo_entry.context_for([*first, answer, *_meeting(5_000)], 16_384) == 32_768
    # 큰 엔진을 작게 다시 켜지는 않는다
    assert turbo_entry.context_for(_meeting(3_700), 65_536) == 65_536


class Process:
    """엔진 프로세스 대역"""

    def __init__(self, args):
        self.context = args[args.index("--max-context") + 1]
        self._ended = threading.Event()
        self.terminate = self.kill = self._ended.set

    def poll(self):
        return 0 if self._ended.is_set() else None

    def wait(self, timeout=None):
        if not self._ended.wait(timeout):
            raise subprocess.TimeoutExpired("engine", timeout)


def test_a_longer_meeting_starts_the_engine_again(monkeypatch):
    for name in ("ensure_receipt", "model_dir", "engine_env"):
        monkeypatch.setattr(turbo_entry.turbo, name, lambda: None)
    monkeypatch.setattr(turbo_entry.turbo, "engine_binary", lambda name: name)
    monkeypatch.setattr(turbo_entry.Engine, "wait_ready", lambda self: None)
    started = []

    def popen(args, **_):
        started.append(Process(args))
        return started[-1]

    engine = turbo_entry.Engine(MODEL, 16_384, popen=popen)
    until_it_ends = threading.Thread(target=engine.wait, daemon=True)
    until_it_ends.start()
    engine.make_room(_meeting(3_700))
    assert len(started) == 1
    engine.make_room(_meeting(37_000))
    assert [p.context for p in started] == ["16384", "32768"]
    assert started[0].poll() == 0 and engine.proc is started[1]
    engine.restart()  # 멈춘 엔진은 같은 크기로 다시 켠다
    assert [p.context for p in started] == ["16384", "32768", "32768"]
    # 다시 켠 것은 끝난 것이 아니다. 스스로 끝나면 알아챈다.
    until_it_ends.join(0.2)
    assert until_it_ends.is_alive()
    started[2].terminate()
    until_it_ends.join(5)
    assert not until_it_ends.is_alive()


def test_every_request_makes_room_first(serve):
    stub = EngineStub(words(SUMMARY))
    _summarize(serve(stub))
    assert stub.asked == [2]
