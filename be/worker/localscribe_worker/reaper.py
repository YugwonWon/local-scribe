import logging
import time

from . import db

log = logging.getLogger("localscribe_worker")

_SLEPT_SECONDS = 60.0


def _wait_awake(shutdown_event, seconds, clock=time.time) -> None:
    """맥이 잠들지 않고 `seconds`가 지날 때까지 기다린다.

    잠든 동안에는 살아 있는 작업의 신호도 끊긴다. 깨자마자 거두면 그 작업을 처음부터 다시 하게 된다.
    """
    while True:
        began = clock()
        if shutdown_event.wait(seconds) or clock() - began < seconds + _SLEPT_SECONDS:
            return


def run_reaper_loop(database_url, stale_minutes, interval_seconds, shutdown_event) -> None:
    while not shutdown_event.is_set():
        conn = None
        try:
            conn = db.connect(database_url)
            requeued, failed = db.reap_stale(conn, stale_minutes)
            if requeued or failed:
                log.warning("worker reaper: requeued=%s failed=%s", requeued, failed)
        except Exception:  # next interval retries DB recovery
            log.exception("worker reaper failed")
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:  # noqa: BLE001 — close failure must not stop polling
                    pass
        _wait_awake(shutdown_event, interval_seconds)
