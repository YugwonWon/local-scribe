import threading

import pytest

from localscribe_worker import reaper


@pytest.mark.parametrize(
    ("clock", "waits"),
    [([0, 300], 1), ([0, 4000, 4000, 4300], 2), ([0, 999, 999, 1999, 1999, 2299], 3)],
)
def test_a_mac_that_just_woke_up_is_given_time_to_beat_again(clock, waits):
    # 한 시간 잠들었다 깨면 살아 있는 작업의 신호도 한 시간 전 것이다
    seen = []

    class Event:
        def wait(self, seconds):
            seen.append(seconds)
            return False

    reaper._wait_awake(Event(), 300, clock=iter(clock).__next__)
    assert seen == [300] * waits


def test_reaper_loop_retries_after_database_error(monkeypatch):
    shutdown = threading.Event()
    calls = []

    class Connection:
        def close(self):
            calls.append("close")

    monkeypatch.setattr(reaper.db, "connect", lambda url: Connection())

    def _reap_stale(conn, stale_minutes):
        calls.append(stale_minutes)
        if calls.count(stale_minutes) == 1:
            raise RuntimeError("db unavailable")
        shutdown.set()
        return 0, 0

    monkeypatch.setattr(reaper.db, "reap_stale", _reap_stale)

    reaper.run_reaper_loop("postgresql://unused", 30, 0.001, shutdown)

    assert calls.count(30) == 2
