"""요약·할 일 모델에 묻고 답을 조각으로 받는다. 기다리는 동안 진행률을 알린다.

회의가 길면 답을 쓰기 전에 읽는 데만 10분이 넘게 걸린다(68분 회의: 읽기 15분 32초, 쓰기 6분 32초).
그래서 읽은 양(서버가 보내는 신호)과 쓴 양(답이 회의의 어디까지 왔는지)을 함께 잰다. 밖으로 나가는
것은 숫자뿐이다.
"""

import json
import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import httpx

from .errors import LLM_INVALID_RESPONSE, LLM_REQUEST_FAILED, ErrorKind, WorkerError

log = logging.getLogger("localscribe_worker")

# 답 토큰 하나를 쓰는 시간은 전사 토큰 하나를 읽는 시간의 4.3~6.3배다 (turbo-fieldfare 실측 9건)
_WRITE_COST = 5
_MIN_INTERVAL_SECONDS = 1.5
# 읽는 동안의 신호. mlx_lm.server가 보내는 모양이고 turbo_entry도 같은 모양으로 보낸다.
_READING = re.compile(r": keepalive (\d+)/(\d+)")


@dataclass(frozen=True)
class Conversation:
    """끝난 요약 대화. 서버가 이미 읽은 글이라, 이어서 물으면 새 질문만 읽는다."""

    model: str
    transcript: str
    messages: list[dict[str, str]]


class AnswerProgress:
    """답 하나의 진행률(1~99)을 알린다. 못 알려도 답은 계속 받는다."""

    def __init__(
        self,
        report: Callable[[int], None],
        *,
        answer_tokens: Callable[[int], float],
        written: Callable[[str], float],
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        """`answer_tokens`는 읽을 양으로 어림한 답의 길이, `written`은 답이 온 자리(0~1)다."""
        self._report = report
        self._answer_tokens = answer_tokens
        self._written = written
        self._clock = clock
        self._last: float | None = None
        self._reading_share = 0.0

    def __call__(self, line: str, parts: list[str]) -> None:
        now = self._clock()
        if self._last is not None and now - self._last < _MIN_INTERVAL_SECONDS:
            return
        try:
            fraction = self._fraction(line, parts)
            if fraction is None:
                return
            self._last = now
            self._report(min(max(int(fraction * 100), 1), 99))
        except Exception:  # noqa: BLE001 — 진행률 때문에 답을 잃지 않는다
            log.warning("could not report the progress of the answer", exc_info=True)

    def _fraction(self, line: str, parts: list[str]) -> float | None:
        text = "".join(parts)
        if text:
            # 답을 쓰는 동안에도 다 읽었다는 신호가 계속 온다. 그것을 따르면 진행률이 뒤로 간다.
            return self._reading_share + (1 - self._reading_share) * self._written(text)
        m = _READING.fullmatch(line)
        done, total = (int(m[1]), int(m[2])) if m else (0, 0)
        if total == 0:
            return None
        self._reading_share = total / (total + _WRITE_COST * self._answer_tokens(total))
        return self._reading_share * min(done / total, 1)


def _read_stream(response: httpx.Response, progress: AnswerProgress | None) -> tuple[str, str]:
    """SSE 조각을 이어 (본문, finish_reason)으로 돌려준다."""
    parts: list[str] = []
    finish_reason = None
    for line in response.iter_lines():
        if line.startswith("data:"):  # 나머지는 prefill 동안의 keepalive 주석과 빈 줄
            data = line.removeprefix("data:").strip()
            if data == "[DONE]":
                break
            choice = json.loads(data)["choices"][0]
            parts.append(choice["delta"].get("content") or "")
            finish_reason = choice.get("finish_reason") or finish_reason
        if progress is not None:
            progress(line, parts)
    if finish_reason is None:
        # mlx_lm.server는 길이를 알리지 않고 연결을 닫아 끝낸다. 생성 도중 죽어도 httpx에는
        # 정상 종료로 보이므로 여기서 연결 실패로 가른다.
        raise WorkerError(
            LLM_REQUEST_FAILED, "stream ended without a finish_reason", ErrorKind.TRANSIENT
        )
    return "".join(parts), finish_reason


def request_answer(
    payload: dict[str, Any],
    *,
    base_url: str,
    api_key: str | None,
    timeout_seconds: float,
    progress: AnswerProgress | None = None,
) -> tuple[str, str | None]:
    """답을 끝까지 받아 (본문, finish_reason)으로 돌려준다.

    통째로 받으면 타임아웃이 생성 전체에 걸린다. M2 16GB의 4B는 초당 약 13토큰이라 3.7k토큰짜리
    정상 요약도 300초를 넘고, 루프는 예산을 다 쓰기 전에 끊겨 재시도가 시작되지 못했다.
    스트림이면 서버가 조용한 시간에만 걸린다.
    """
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    try:
        with (
            httpx.Client(timeout=timeout_seconds) as client,
            client.stream(
                "POST",
                f"{base_url}/chat/completions",
                headers=headers,
                json={**payload, "stream": True},
            ) as response,
        ):
            if response.status_code >= 400:
                response.read()
                retryable = response.status_code in {408, 429} or response.status_code >= 500
                raise WorkerError(
                    LLM_REQUEST_FAILED,
                    response.text,
                    ErrorKind.TRANSIENT if retryable else ErrorKind.PERMANENT,
                )
            if response.headers.get("content-type", "").startswith("application/json"):
                # 스트림을 모르는 서버는 답을 통째로 준다.
                choice = json.loads(response.read())["choices"][0]
                return choice["message"]["content"], choice.get("finish_reason")
            return _read_stream(response, progress)
    except httpx.TimeoutException as exc:
        # 타임아웃은 TRANSIENT가 아니다. 프롬프트도 모델도 temperature=0도 그대로라
        # 다음 시도는 같은 자리에서 같은 시간을 쓰고 죽는다 — 게다가 관리형 서버는
        # job마다 내려가서 prompt cache까지 비어 있으므로 prefill을 통째로 다시
        # 태운다. mtg_22가 15분짜리 실패를 세 번 반복하고 45분 뒤에 실패했다.
        raise WorkerError(LLM_REQUEST_FAILED, str(exc), ErrorKind.PERMANENT) from exc
    except httpx.RequestError as exc:
        # 연결 실패는 다르다 — 서버가 아직 안 떴거나 재기동 중일 수 있다.
        raise WorkerError(LLM_REQUEST_FAILED, str(exc), ErrorKind.TRANSIENT) from exc
    except (IndexError, KeyError, TypeError, json.JSONDecodeError) as exc:
        raise WorkerError(LLM_INVALID_RESPONSE, str(exc), ErrorKind.PERMANENT) from exc
