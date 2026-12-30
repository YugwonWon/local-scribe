"""요약을 끝낸 자식이 같은 회의의 할 일 찾기를 이어서 한다 (`__main__.run_single_job`)."""

import threading
from contextlib import contextmanager
from types import SimpleNamespace

import pytest

from localscribe_worker import db
from localscribe_worker.__main__ import run_single_job
from localscribe_worker.contracts import SummaryResponse
from localscribe_worker.errors import ErrorKind, WorkerError
from localscribe_worker.llm_answer import Conversation
from localscribe_worker.storage import Storage
from tests.conftest import seed_job, seed_meeting
from tests.test_supervisor import _settings_stub

TALK = Conversation("model", "전사", [{"role": "user", "content": "전사"}])


@pytest.fixture
def meeting(conn):
    """전사를 마친 회의. 요약, 검색 색인, 할 일 찾기가 앱이 넣는 순서대로 기다린다."""
    mid = seed_meeting(conn, status="done", processing_version=0)
    conn.execute(
        """INSERT INTO utterance(meeting_id, diar_label, start_ms, end_ms, text, status,
                                 order_index, processing_version)
           VALUES (%s, 'S0', 0, 1000, '말', 'ok', 0, 0)""",
        (mid,),
    )
    base = {"schema_version": 1, "meeting_id": mid, "processing_version": 0, "model": "model"}
    summary = seed_job(conn, type="summarize_meeting", meeting_id=mid, payload=base)
    conn.execute(
        """INSERT INTO meeting_summary(meeting_id, processing_version, job_id, model, status)
           VALUES (%s, 0, %s, 'model', 'queued')""",
        (mid, summary),
    )
    index = seed_job(conn, type="index_meeting", meeting_id=mid)
    run_id = conn.execute(
        """INSERT INTO lens_extraction_run(meeting_id, processing_version, status, model)
           VALUES (%s, 0, 'queued', 'model') RETURNING id""",
        (mid,),
    ).fetchone()["id"]
    lenses = seed_job(
        conn,
        type="extract_lenses",
        meeting_id=mid,
        payload={**base, "extraction_run_id": run_id},
    )
    conn.execute("UPDATE lens_extraction_run SET job_id=%s WHERE id=%s", (lenses, run_id))
    return SimpleNamespace(id=mid, summary=summary, index=index, lenses=lenses)


class Llm:
    """서버와 두 클라이언트의 대역. 일어난 일을 순서대로 적는다."""

    def __init__(self, on_summary=lambda: None):
        self.log, self.on_summary, self.conversation = [], on_summary, None

    @contextmanager
    def server(self, model):
        self.log.append("on")
        try:
            yield None
        finally:
            self.log.append("off")

    def summarize(self, **kwargs):
        self.log.append("summary")
        self.on_summary()
        self.conversation = TALK
        return SummaryResponse(topics=[], segments=[])

    def extract(self, *, after=None, **kwargs):
        self.log.append(("lenses", after))
        return []


def _run(pg_url, tmp_path, llm, shutdown=None):
    return run_single_job(
        _settings_stub(pg_url),
        Storage(str(tmp_path)),
        shutdown or threading.Event(),
        connect_fn=lambda: db.connect(pg_url),
        build_models_fn=lambda payload, settings: None,
        build_embedder_fn=lambda payload, settings: None,
        build_text_embedder_fn=lambda settings: None,
        build_lens_client_fn=lambda settings: llm,
        build_summary_client_fn=lambda settings: llm,
        llm_server_fn=llm.server,
    )


def _status(conn, job):
    return conn.execute("SELECT status FROM job WHERE id=%s", (job,)).fetchone()["status"]


def test_the_lenses_follow_on_the_same_server(conn, pg_url, tmp_path, meeting):
    llm = Llm()
    assert _run(pg_url, tmp_path, llm) == 0
    assert llm.log == ["on", "summary", ("lenses", TALK), "off"]
    assert _status(conn, meeting.summary) == _status(conn, meeting.lenses) == "done"
    # 검색 색인은 다음 자식의 몫이다. 그 모델까지 함께 올리지 않는다.
    assert _status(conn, meeting.index) == "queued"


def test_a_failed_summary_is_not_followed(conn, pg_url, tmp_path, meeting):
    def fail():
        raise WorkerError("llm_invalid_response", "x", ErrorKind.PERMANENT)

    llm = Llm(on_summary=fail)
    assert _run(pg_url, tmp_path, llm) == 0
    assert llm.log == ["on", "summary", "off"]
    assert _status(conn, meeting.lenses) == "queued"


def test_quitting_the_app_stops_before_the_lenses(conn, pg_url, tmp_path, meeting):
    shutdown = threading.Event()
    llm = Llm(on_summary=shutdown.set)
    _run(pg_url, tmp_path, llm, shutdown)
    assert llm.log == ["on", "summary", "off"]
    assert _status(conn, meeting.lenses) == "queued"


def test_nothing_follows_when_no_lenses_are_wanted(conn, pg_url, tmp_path, meeting):
    conn.execute("UPDATE job SET status='failed', error='{}' WHERE id=%s", (meeting.lenses,))
    llm = Llm()
    assert _run(pg_url, tmp_path, llm) == 0
    assert llm.log == ["on", "summary", "off"]


def test_lenses_asked_for_later_start_their_own_talk(conn, pg_url, tmp_path, meeting):
    # 화면의 '다시 찾기'처럼 요약 없이 할 일 찾기만 돌 때
    conn.execute("DELETE FROM job WHERE id = ANY(%s)", ([meeting.summary, meeting.index],))
    llm = Llm()
    assert _run(pg_url, tmp_path, llm) == 0
    assert llm.log == ["on", ("lenses", None), "off"]
