"""답을 기다리는 동안의 진행률 (`llm_answer.py`)."""

import pytest

from localscribe_worker.llm_answer import AnswerProgress


def _progress(report, clock=None, written=lambda text: 0.5):
    ticks = iter(range(0, 10_000, 10))
    return AnswerProgress(
        report,
        answer_tokens=lambda prompt_tokens: 200,
        written=written,
        clock=clock or (lambda: next(ticks)),
    )


def test_reading_and_writing_share_the_bar_by_the_time_they_take():
    heard = []
    progress = _progress(heard.append)
    # 읽기 1,000토큰과 쓰기 200토큰(5배 느리다)은 걸리는 시간이 같다 → 절반씩
    progress(": keepalive 0/1000", [])
    progress(": keepalive 500/1000", [])
    progress(": keepalive 1000/1000", [])
    progress("data: …", ["답"])
    assert heard == [1, 25, 50, 75]


def test_a_reading_signal_during_the_writing_does_not_move_it_back():
    heard = []
    progress = _progress(heard.append)
    progress(": keepalive 1000/1000", [])
    progress("data: …", ["답"])
    progress(": keepalive 1000/1000", ["답"])
    assert heard == [50, 75, 75]


def test_it_never_says_finished():
    heard = []
    _progress(heard.append, written=lambda text: 1.0)("data: …", ["답"])
    assert heard == [99]


@pytest.mark.parametrize("line", ["", ": waiting", ": keepalive 0/0"])
def test_lines_that_say_nothing_are_skipped(line):
    heard = []
    _progress(heard.append)(line, [])
    assert heard == []


def test_it_reports_at_most_every_few_seconds():
    heard, now = [], [0.0]
    progress = _progress(heard.append, clock=lambda: now[0])
    for now[0] in (0.0, 0.5, 1.0, 2.0):
        progress(f": keepalive {int(now[0] * 100)}/1000", [])
    assert heard == [1, 10]


def test_a_failed_report_does_not_cost_the_answer(caplog):
    def broken(_):
        raise RuntimeError("database gone")

    _progress(broken)("data: …", ["답"])
    assert "could not report" in caplog.text
