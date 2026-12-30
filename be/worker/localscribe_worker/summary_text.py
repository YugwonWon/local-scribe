"""요약을 줄 형식의 글로 받는다 — turbo-fieldfare(Gemma 4 26B)가 쓰는 모양.

JSON으로 받으면 답의 41%가 괄호와 항목 이름이었다(695토큰 가운데 내용은 409, 실측).
이 엔진은 토큰 하나를 쓰는 데 읽을 때의 다섯 배가 걸리고 JSON 강제 출력도 없어서, 쉼표 하나가 빠지면
답을 통째로 다시 받아야 했다. 줄 형식에는 그런 실패가 없다.

모델은 천 토큰에 한 번쯤 엉뚱한 글자를 쓴다. 실제로 나온 것: `SPE커 이도윤`, `Segment 와 335-371`,
`화로_007`. 그 한 글자 때문에 단락이나 사람이 통째로 빠지지 않게, 라벨과 번호는 줄의
자리와 이웃을 보고 되살린다.

`parse`는 `summary_client`의 JSON 답과 같은 모양을 돌려준다. 값 검사와 인덱스 정리는 그쪽이 한다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

MAX_SPEAKER_POINTS = 4
MAX_OPEN_ISSUES = 5
MAX_SUGGESTED_TAGS = 3

# 무엇을 쓸지는 JSON으로 받는 쪽(summary_client)과 같은 말이다. 고칠 때는 함께 고친다.
_RULES = (
    "Topics lists short phrases naming what was discussed. After it comes one Segment block "
    "for each consecutive chunk of the conversation. Both indexes must be index values from "
    "the supplied utterances, in the order given. Segments must not overlap: each segment "
    "starts after the previous one ends, and no index appears in two segments. "
    "Title is a short noun phrase naming the subject of the segment. "
    "Bullets are short sentences restating what was said in that segment. "
    "Use at most 5 bullets per segment, fewer when little was said; when there is "
    "more to say, start a new segment instead. Never repeat a bullet. "
    "Overview is one paragraph of 3 to 5 sentences about the whole conversation: "
    "what it was about, the main results or arguments with their reasons, and how "
    "it ended. "
)
_SPEAKER_RULES = (
    "Write one Speaker block per speaker who said something of substance: the speaker, "
    "copied exactly as written in the transcript, and at most {max_points} short sentences "
    "giving what that person argued, reported or proposed, and why. "
    "Refer to people by name only in the Speaker blocks; elsewhere leave out who said it. "
)
_ISSUE_RULES = (
    "Open issues lists at most {max_issues} questions or disagreements that the conversation "
    "itself left unsettled; write nothing under it when there are none. "
)
_TAG_RULES = (
    "Tags lists at most {max_tags} names chosen from the existing tags listed after the "
    "transcript that clearly fit this whole conversation. Copy each name exactly as listed. "
    "Never invent a new tag. Write nothing under it when none clearly fits. "
)


def rules(*, with_speakers: bool, with_tags: bool) -> str:
    parts = [_RULES]
    if with_speakers:
        parts.append(_SPEAKER_RULES.format(max_points=MAX_SPEAKER_POINTS))
    parts.append(_ISSUE_RULES.format(max_issues=MAX_OPEN_ISSUES))
    if with_tags:
        parts.append(_TAG_RULES.format(max_tags=MAX_SUGGESTED_TAGS))
    return "".join(parts)


def layout(*, with_speakers: bool, with_tags: bool) -> str:
    blocks = [
        "Answer in plain text with exactly this layout and nothing else. Keep the English "
        "labels as they are:",
        "Topics\n- <topic>",
        "Segment <first index>-<last index>\nTitle <title>\n- <bullet>",
        "Overview\n<paragraph>",
    ]
    if with_speakers:
        blocks.append("Speaker <speaker>\n- <sentence>")
    blocks.append("Open issues\n- <issue>")
    if with_tags:
        blocks.append("Tags\n- <tag>")
    return "\n\n".join(blocks)


def reach(utterances: int, chars: int) -> str:
    """전사 바로 뒤에 붙이는 말. 긴 회의를 몇 단락으로 뭉뚱그리거나 뒷부분을 빠뜨리지 않게 한다.

    적어도 몇 단락인지는 전사 글자 수로 정한다: 15분 5, 40분 8, 1시간 11, 3시간 18.
    그보다 짧은 회의에는 붙이지 않는다 — 놔두면 모델이 알맞게 나누는데, 적은 수를 말하면
    거기에 맞춰 뭉뚱그린다. 몇 마디뿐인 녹음에는 3~5문장을 채우려고 없던 말을 붙이므로 따로 말한다.
    """
    if chars < 300:
        return (
            "\nVery little was said. Write one Segment and one short sentence as the Overview, "
            "and add nothing that was not said."
        )
    least = round(chars**0.5 / 18)
    if least < 5:
        return ""
    return (
        f"\nWrite at least {least} Segment blocks. The first one starts at 1, each one starts "
        f"right after the one before it ends, and the last one ends at {utterances}."
    )


# 라벨은 모델이 토큰 하나로 쓰는 낱말이다. 꾸밈 기호(#, *)를 붙이는 일도 있다.
_LABEL = re.compile(
    r"[#*\s]*(Topics|Segment|Title|Overview|Speaker|Open issues|Tags)\b([*:\s]*)(.*)", re.IGNORECASE
)
_ITEM = re.compile(r"[-*•]\s+")
_TITLE = re.compile(r"[#*\s]*Title\b", re.IGNORECASE)
# 앞 번호만 깨져 "…-328"이 되기도 한다. 그 숫자는 끝 번호다.
_RANGE = re.compile(r"(\d*)\s*[-–—~]\s*(\d+)|(\d+)")
_NOTHING = {"", "none", "없음"}


@dataclass
class _Block:
    label: str
    rest: str
    title: str = ""
    lines: list[str] = field(default_factory=list)


def _items(lines: list[str]) -> list[str]:
    texts = [re.sub(r"^[-*•]\s*", "", line).strip() for line in lines]
    return [t for t in texts if t.strip("()-. ").lower() not in _NOTHING]


def _heading(line: str, after: str, block: _Block | None) -> _Block | None:
    """블록을 여는 줄이면 그 블록. 라벨과 같은 낱말로 시작하는 보통 문장은 아니다."""
    m = _LABEL.fullmatch(line)
    if m is None or _ITEM.match(line):
        return None
    label, rest = m[1].lower(), m[3].strip("* ")
    fits = {
        "segment": rest[:1].isdigit() or bool(_TITLE.match(after)),
        "title": block is not None and block.label == "segment" and not block.lines,
        "speaker": bool(rest) and bool(_ITEM.match(after)),
    }
    return _Block(label, rest) if fits.get(label, not rest or ":" in m[2]) else None


def _broken_heading(line: str, after: str, *, joined: bool) -> _Block:
    """빈 줄 다음에 온, 라벨도 글머리도 없는 줄. 앞 블록에 붙이면 다른 사람의 의견이 섞인다."""
    rest = line.partition(" ")[2].strip()
    if _TITLE.match(after) or (rest[:1].isdigit() and _ITEM.match(after)):
        return _Block("segment", rest or line)
    if _ITEM.match(after):
        # 뒤로 갈수록 "Speaker"를 빼고 이름만 적기도 한다. 그때는 줄 전체가 이름이다.
        name = rest or line
        return _Block("open issues", "") if line[:4].lower() == "open" else _Block("speaker", name)
    # 글머리 없는 문단은 전체 요약뿐이다. 문장이 아닌데 바로 아래에 글이 이어지면 라벨이다.
    return _Block("overview", "" if joined and line[-1] not in ".!?。" else line)


def _blocks(text: str) -> list[_Block]:
    lines = [line.strip() for line in text.splitlines()]
    lines = [line for line in lines if not line.startswith("```")]
    summed_up = any((m := _LABEL.fullmatch(x)) and m[1].lower() == "overview" for x in lines)
    blocks: list[_Block] = []
    for i, line in enumerate(lines):
        if not line:
            continue
        block = blocks[-1] if blocks else None
        after = next((later for later in lines[i + 1 :] if later), "")
        opened = _heading(line, after, block)
        if (
            opened is None
            and block is not None
            and block.lines
            and not lines[i - 1]
            and not _ITEM.match(line)
        ):
            opened = _broken_heading(line, after, joined=any(lines[i + 1 : i + 2]))
            if opened.label == "overview" and (summed_up or block.label != "segment"):
                opened = None
        if opened is None:
            if block is not None:
                block.lines.append(line)
        elif opened.label == "title":
            block.title = opened.rest
        else:
            blocks.append(opened)
    return blocks


def _place(segments: list[dict], last: int) -> list[dict]:
    """단락은 회의 순서대로 이어진다. 못 읽었거나 앞뒤와 어긋난 번호는 이웃의 번호로 정한다."""
    placed: list[dict] = []
    done = 0  # 앞 단락의 끝
    for i, segment in enumerate(segments):
        start, end = segment["start_index"], segment["end_index"]
        after = segments[i + 1]["start_index"] if i + 1 < len(segments) else 0
        if placed and not start and after == done + 1:
            # 번호를 못 읽었는데 앞뒤 단락이 바로 이어진다. 따로 둘 자리가 없어 앞 단락에 넣는다.
            placed[-1]["bullets"] += segment["bullets"]
            continue
        placed.append(segment)
        if 0 < start <= end <= done:
            continue  # 앞 단락 안에 든다. 겹친 단락은 _resolve_segments가 합친다.
        later = ((s["start_index"], s["end_index"]) for s in segments[i + 1 :])
        following, its_end = next((x for x in later if done + 1 < x[0] <= last), (last + 1, 0))
        if not done < start < following:
            start = done + 1
        if not start <= end <= last or end >= max(following, its_end):
            end = max(following - 1, start)
        segment["start_index"], segment["end_index"] = start, end
        done = end
    return placed


def parse(text: str, last: int) -> dict:
    """요약 답을 읽는다. 단락도 전체 요약도 없으면 ValueError.

    한두 마디뿐인 회의에는 단락이나 단락의 내용을 쓰지 않기도 한다.
    """
    out = read(text, last)
    if not out["segments"] and not out.get("overview"):
        raise ValueError("the answer has neither a Segment block nor an overview")
    return out


def read(text: str, last: int) -> dict:
    """줄 형식의 답을 JSON 답과 같은 사전으로 바꾼다. `last`는 마지막 발화의 번호다."""
    out: dict = {"topics": [], "segments": [], "speakers": [], "open_issues": [], "tags": []}
    for block in _blocks(text):
        items = _items(block.lines)
        if block.label == "segment":
            m = _RANGE.search(block.rest)
            beside = block.rest[m.end() :] if m else block.rest  # 제목을 번호 옆에 적기도 한다
            title = block.title or beside.strip(" *:.") or "".join(items[:1])
            if title:
                out["segments"].append(
                    {
                        "start_index": int(m[1] or m[3] or 0) if m else 0,
                        "end_index": int(m[2] or 0) if m else 0,
                        "title": title,
                        "bullets": items,
                    }
                )
        elif block.label == "speaker":
            out["speakers"].append({"speaker": block.rest.rstrip(": "), "points": items})
        elif block.label == "overview":
            out["overview"] = " ".join(_items([block.rest, *block.lines]))
        else:
            out[block.label.replace(" ", "_")] = _items([block.rest, *block.lines])
    out["segments"] = _place(out["segments"], last)
    return out


# 이만큼(1분 남짓) 말한 구간이 어느 단락에도 없으면 빠뜨린 것이다. 인사나 맞장구는 빠져도 된다.
_SKIPPED_CHARS = 500
_CHARS_PER_SEGMENT = 2_500


def skipped(segments: list[dict], lengths: list[int]) -> list[tuple[int, int]]:
    """어느 단락에도 들지 않은 구간들의 (첫 번호, 끝 번호). `lengths`는 발화마다의 글자 수다.

    긴 녹음에서는 부탁한 단락 수를 채우고 남은 곳을 건너뛰기도 한다. 68분 녹음에서 1분 반과
    23분이 빠진 적이 있다. 23분은 앞의 말을 되풀이한 곳이었지만, 단락에 없으면
    읽는 사람은 그런 줄도 모른다.
    """
    gaps, covered = [], 0
    spans = sorted((s["start_index"], s["end_index"]) for s in segments)
    for start, end in [*spans, (len(lengths) + 1, 0)]:
        if sum(lengths[covered : start - 1]) >= _SKIPPED_CHARS:
            gaps.append((covered + 1, start - 1))
        covered = max(covered, end)
    return gaps


def ask_skipped(gaps: list[tuple[int, int]], lengths: list[int]) -> tuple[str, int]:
    """빠진 구간의 단락만 더 써 달라는 말과, 적어도 몇 단락인지."""
    least = [max(round(sum(lengths[a - 1 : b]) / _CHARS_PER_SEGMENT), 1) for a, b in gaps]
    ranges = [f"{a}-{b}" for a, b in gaps]
    wanted = " and ".join(f"at least {n} for {r}" for n, r in zip(least, ranges, strict=True))
    question = (
        f"Your Segment blocks leave out utterances {', '.join(ranges)}. Write the missing Segment "
        f"blocks in the same layout and language, {wanted}. Write nothing else."
    )
    return question, sum(least)


def ask_unheard(speakers: list[str]) -> tuple[str, int]:
    """의견이 빠진 사람들의 블록만 더 써 달라는 말과, 몇 블록인지."""
    question = (
        f"Your answer has no Speaker block for {', '.join(speakers)}. Write one Speaker block for "
        "each of them in the same layout and language. Write nothing else."
    )
    return question, len(speakers)


def fill(segments: list[dict], found: list[dict], gaps: list[tuple[int, int]]) -> list[dict]:
    """더 받은 단락을 제자리에 끼운다. 빠진 구간 밖으로 나간 번호는 그 구간 안으로 자른다."""
    added = []
    for segment in found:
        for first, last in gaps:
            start, end = max(segment["start_index"], first), min(segment["end_index"], last)
            if start <= end:
                added.append({**segment, "start_index": start, "end_index": end})
                break
    return sorted([*segments, *added], key=lambda s: s["start_index"])


_BLOCK = re.compile(r"^(?:Segment|Speaker) ", re.MULTILINE)


def more_written(text: str, blocks: int) -> float:
    """더 써 달라고 한 블록들의 답이 온 자리(0~1)."""
    return min(len(_BLOCK.findall(text)) / (blocks + 1), 1)


_SEGMENT = re.compile(r"^Segment (\d+)-(\d+)", re.MULTILINE)
_CHARS_PER_PART = 250  # 단락 하나와 전체 요약의 보통 길이


def written(text: str, utterances: int, voices: int) -> float:
    """지금까지의 답이 온 자리(0~1). 나누는 값은 실제 답의 글자 수 비율이다."""
    if "\nOpen issues" in text:
        return 0.97
    if people := text.count("\nSpeaker "):
        return 0.73 + 0.24 * min(people / max(voices, 1), 1)
    _, found, overview = text.partition("\nOverview")
    if found:
        return 0.62 + 0.11 * min(len(overview) / _CHARS_PER_PART, 1)
    segments = list(_SEGMENT.finditer(text))
    if not segments:
        return 0.02
    start, end = int(segments[-1][1]) - 1, int(segments[-1][2])
    within = min((len(text) - segments[-1].end()) / _CHARS_PER_PART, 1)
    return 0.05 + 0.57 * min((start + (end - start) * within) / utterances, 1)
