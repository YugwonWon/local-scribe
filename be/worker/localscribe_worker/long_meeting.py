"""긴 회의를 나눠 묻고 합친다 — JSON으로 답하는 작은 모델(Qwen3.5)이 쓰는 길.

Qwen3.5 4B는 40분 회의(전사 19,800자, 13,000토큰)를 한 번에 요약하며 4,400토큰을 썼다.
두 배쯤 길면 답이 한도(8,192토큰)를 넘어 통째로 버려지고, 18,000토큰짜리 회의에서는 같은 말을
되풀이하기도 한다. 그래서 16,000토큰마다 나눈다.

turbo-fieldfare(Gemma 4 26B)는 나누지 않는다. 답이 짧고, 빠진 구간은 이어서 묻는다(`summary_text`).
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable
from typing import Any

from .contracts import SummaryResponse, SummarySpeakerPoints
from .summary_text import MAX_OPEN_ISSUES, MAX_SPEAKER_POINTS, MAX_SUGGESTED_TAGS

#: 여기까지는 한 번에 묻는다. 넘으면 아래 크기로 나눈다. 나눈 것이 이 한도에 다시 걸리지 않게
#: 둘 사이를 넉넉히 둔다.
_CHARS_AT_ONCE = 20_000
_CHARS_PER_PART = 16_000
_MAX_TOPICS = 10


def split(utterances: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    """발화 경계에서 글자 수가 비슷하게 나눈다. 짧은 회의는 하나 그대로다."""
    lengths = [len(str(u.get("text") or "")) for u in utterances]
    total = sum(lengths)
    if total <= _CHARS_AT_ONCE:
        return [utterances]
    count = -(-total // _CHARS_PER_PART)
    parts: list[list[dict[str, Any]]] = [[] for _ in range(count)]
    before = 0
    for utterance, length in zip(utterances, lengths, strict=True):
        parts[min((before + length // 2) * count // total, count - 1)].append(utterance)
        before += length
    return [part for part in parts if part]


def share(
    report: Callable[[int], None] | None, index: int, count: int
) -> Callable[[int], None] | None:
    """나눈 것 하나의 진행률(1~99)을 전체의 제자리로 옮겨 알린다."""
    if report is None:
        return None
    return lambda percent: report(min(max((index * 100 + percent) // count, 1), 99))


def _in_turn(lists: list[list[str]], limit: int) -> list[str]:
    """한쪽으로 쏠리지 않게 돌아가며 `limit`개까지 고른다. 순서는 회의 순서 그대로다."""
    ranked = sorted((rank, i) for i, items in enumerate(lists) for rank in range(len(items)))
    picked: dict[str, tuple[int, int]] = {}
    for rank, i in ranked:
        if len(picked) < limit:
            picked.setdefault(lists[i][rank], (i, rank))
    return sorted(picked, key=lambda text: picked[text])


def join(parts: list[SummaryResponse]) -> SummaryResponse:
    """나눠 받은 요약을 하나로 합친다. 개수 제한이 있는 것은 각 부분에서 고르게 고른다."""
    said: dict[str, list[list[str]]] = {}
    for part in parts:
        for speaker in part.speaker_points:
            said.setdefault(speaker.diar_label, []).append(speaker.points)
    votes = Counter(tag for part in parts for tag in part.suggested_tags)
    return SummaryResponse(
        topics=_in_turn([part.topics for part in parts], _MAX_TOPICS),
        segments=[segment for part in parts for segment in part.segments],
        overview=" ".join(part.overview for part in parts if part.overview),
        speaker_points=[
            SummarySpeakerPoints(diar_label=voice, points=_in_turn(lists, MAX_SPEAKER_POINTS))
            for voice, lists in said.items()
        ],
        open_issues=_in_turn([part.open_issues for part in parts], MAX_OPEN_ISSUES),
        suggested_tags=[tag for tag, _ in votes.most_common(MAX_SUGGESTED_TAGS)],
    )
