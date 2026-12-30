import json
import logging
import re
from collections.abc import Callable
from typing import Any

from pydantic import BaseModel, ConfigDict

from . import long_meeting, summary_text
from .contracts import (
    NonEmptyText,
    SummaryLanguage,
    SummaryResponse,
    SummarySegmentCandidate,
    SummarySpeakerPoints,
)
from .errors import LLM_INVALID_RESPONSE, ErrorKind, WorkerError
from .korean_text import close_up
from .llm_answer import AnswerProgress, Conversation, request_answer
from .models import specs
from .output_language import output_language_instruction
from .summary_text import MAX_OPEN_ISSUES, MAX_SPEAKER_POINTS, MAX_SUGGESTED_TAGS

log = logging.getLogger("localscribe_worker")

# 모델은 utterance id가 아니라 1-based index로 경계를 지목한다. 4B급 로컬 모델은
# "utt_5626" 같은 id 수백 개를 그대로 복사하다 프롬프트에 없는 id를 지어내곤 한다
# (숫자 보간) — 작은 정수는 그 실패 모드가 없고 프롬프트도 짧아진다. 실제 id로의
# 역매핑은 이 클라이언트가 한다.
#
# 불릿 상한이 없으면 4B 모델이 한 구간에서 같은 불릿 묶음을 예산이 다할 때까지
# 되풀이할 수 있다. "최대 5개"만 쓰면 모델이 5를 할당량으로 읽어 같은 불릿으로
# 채우므로, 적으면 덜 쓰고 많으면 구간을 나누라는 말까지 함께 싣는다.
#
# overview는 segments **뒤에** 쓰게 한다 — 단락을 다 정리한 다음이라야 전체를 묶을 수 있다.
# 내용 없는 문장("~이 논의되었습니다")을 금지하는 문단이 없으면 26B도 수치와 이유를 버리고
# "우려가 제기되었습니다"만 남긴다.
_SUMMARY_TASK = (
    "You are given a meeting transcript. Each line is one utterance, formatted as "
    "`<index> <speaker>: <text>`, in chronological order. Write minutes that let "
    "someone who missed the conversation understand it without the transcript. "
)
_CONTENT_RULES = (
    "State the content itself, with the reasons, numbers, dates, names of products "
    "and examples that were given. Never write only that something was discussed, "
    "mentioned, emphasized or raised. "
    "Do not output timestamps. Do not speculate. "
)
_SUMMARY_SYSTEM_PROMPT_BASE = (
    "Return a JSON object with exactly these keys, in this order: {keys}. "
    "topics is an "
    "array of short phrases naming what was discussed. segments splits the "
    "conversation into consecutive chunks; each segment has exactly these fields: "
    "start_index, end_index, title, bullets. start_index and end_index must be "
    "index values from the supplied utterances, in the order given. Segments must "
    "not overlap: each segment starts after the previous one ends, and no index "
    "appears in two segments. "
    "bullets are short sentences restating what was said in that segment. "
    "Use at most 5 bullets per segment, fewer when little was said; when there is "
    "more to say, start a new segment instead. Never repeat a bullet. "
    "overview is one paragraph of 3 to 5 sentences about the whole conversation: "
    "what it was about, the main results or arguments with their reasons, and how "
    "it ended. "
    "{speakers}"
    "open_issues is an array of at most 5 questions or disagreements that the "
    "conversation itself left unsettled; use an empty array when there are none. "
)

# 이름은 요약을 만든 뒤에 붙는 일이 많다(첫 회의는 늘 그렇다). 본문에 이름을 적으면 옛 이름이 글자로
# 굳으므로 발언자별 의견에서만 쓰게 하고, 그 이름도 저장할 때 목소리(diar_label)로 바꾼다.
_SPEAKERS_INSTRUCTION = (
    "speakers is an array with one object per speaker who said something of "
    "substance; each has exactly two fields: speaker, copied exactly as written in "
    "the transcript, and points, an array of at most 4 short sentences giving what "
    "that person argued, reported or proposed, and why. "
    "Refer to people by name only in the speakers array; elsewhere leave out who "
    "said it. "
)

# 한국어 회의록의 말투. 정하지 않으면 모든 줄이 "~가 제시되었습니다"로 끝나 길고 읽기 어렵다.
_KOREAN_STYLE = (
    " When writing Korean, end every bullet, point and open issue in the terse note "
    "style of Korean minutes (-함, -음, -임, -하기로 함, or a noun), and write the "
    "overview in polite full sentences (-습니다)."
)


# 태그는 새로 짓지 않고 기존 목록에서만 고른다 — 매 회의 "배포"·"배포 일정" 같은 비슷한
# 이름이 늘어나면 태그로 묶어 보는 의미가 사라진다. 모델이 목록 밖 이름을 내면
# _pick_tags가 버린다. 후보가 없으면 이 문단 자체를 싣지 않는다.
_TAGS_INSTRUCTION = (
    "tags is an array of at most {max_tags} names chosen from the "
    "existing tags listed after the transcript that clearly fit this whole conversation. "
    "Copy each name exactly as listed. Never invent a new tag. Use an empty array "
    "when none clearly fits. "
)


def _summary_system_prompt(
    output_language: SummaryLanguage, with_tags: bool, with_speakers: bool, as_text: bool = False
) -> str:
    style = "" if output_language == "en" else _KOREAN_STYLE
    language = output_language_instruction("every text", output_language) + style
    if as_text:
        blocks = {"with_speakers": with_speakers, "with_tags": with_tags}
        head = _SUMMARY_TASK + summary_text.rules(**blocks) + _CONTENT_RULES + language
        return f"{head}\n\n{summary_text.layout(**blocks)}"
    keys = ["topics", "segments", "overview"]
    if with_speakers:
        keys.append("speakers")
    keys.append("open_issues")
    if with_tags:
        keys.append("tags")
    base = _SUMMARY_SYSTEM_PROMPT_BASE.format(
        keys=", ".join(keys), speakers=_SPEAKERS_INSTRUCTION if with_speakers else ""
    )
    tags = _TAGS_INSTRUCTION.format(max_tags=MAX_SUGGESTED_TAGS) if with_tags else ""
    return _SUMMARY_TASK + base + _CONTENT_RULES + tags + language


def _pick_tags(returned: Any, candidates: list[str]) -> list[str]:
    """모델이 고른 이름을 후보 표기로 되돌린다. 후보 밖·중복·비문자열은 버리고 상한에서 자른다."""
    if not isinstance(returned, list):
        return []
    by_key = {c.strip().lower(): c for c in candidates}
    picked: list[str] = []
    for name in returned:
        if not isinstance(name, str):
            continue
        match = by_key.get(name.strip().lstrip("#").strip().lower())
        if match is not None and match not in picked:
            picked.append(match)
    return picked[:MAX_SUGGESTED_TAGS]


class _LlmSegment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start_index: int
    end_index: int
    title: NonEmptyText
    bullets: list[NonEmptyText]


class _LlmSummaryResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # topics/segments 생략 허용 — contracts.SummaryResponse와 같은 이유
    topics: list[NonEmptyText] = []
    segments: list[_LlmSegment] = []
    # 아래 넷은 모양을 묻지 않고 받아둔다 — 후보를 주지 않았는데 tags를 내거나, 문자열·객체
    # 배열처럼 엉뚱한 모양으로 내도 그 때문에 요약 전체가 PERMANENT로 죽으면 안 된다.
    # 쓸 값은 _pick_tags·_one_text·_texts·_speaker_points가 골라낸다.
    overview: Any = ""
    speakers: Any = []
    open_issues: Any = []
    tags: Any = []


def _texts(value: Any, limit: int) -> list[str]:
    """문자열만 남긴다. 목록 대신 문장 하나를 내기도 한다."""
    items = value if isinstance(value, list) else [value]
    kept: list[str] = []
    for item in items:
        text = item.strip() if isinstance(item, str) else ""
        if text and text not in kept:
            kept.append(text)
    return kept[:limit]


def _one_text(value: Any) -> str:
    """단락 하나로 만든다. 문장을 목록으로 나눠 내기도 한다."""
    return " ".join(_texts(value, 20))


def _speaker_label(utterance: dict[str, Any]) -> str | None:
    """전사 줄에 적는 화자 표시."""
    return next((str(utterance[k]) for k in _SPEAKER_KEYS if utterance.get(k)), None)


_LAST_NUMBER = re.compile(r"\d+$")


def _voices(utterances: list[dict[str, Any]]) -> dict[str, str]:
    """화자 표시 → 그 사람이 가장 많이 말한 목소리(diar_label)."""
    spoken: dict[str, dict[str, int]] = {}
    for u in utterances:
        label, voice = _speaker_label(u), u.get("diar_label")
        if label and voice:
            chars = spoken.setdefault(label.strip(), {})
            chars[voice] = chars.get(voice, 0) + len(u.get("text") or "")
    return {label: max(chars, key=lambda v: chars[v]) for label, chars in spoken.items()}


def _voice(name: str, voices: dict[str, str]) -> str | None:
    """요약에 적힌 이름의 목소리. 이름을 조금 틀렸어도 누구인지 분명하면 그 사람이다.

    "화자_007"을 "화로_007"로 쓴 적이 있다. 번호나 이름이 그대로 들어 있는 것만 받는다 —
    비슷한 이름까지 맞추면 다른 사람의 의견이 될 수 있다.
    """
    if name in voices:
        return voices[name]
    number = _LAST_NUMBER.search(name)
    near = {
        voice
        for label, voice in voices.items()
        if (len(label) > 1 and label in name)
        or (number and (its := _LAST_NUMBER.search(label)) and int(its[0]) == int(number[0]))
    }
    return near.pop() if len(near) == 1 else None


def _speaker_points(value: Any, voices: dict[str, str]) -> list[SummarySpeakerPoints]:
    """전사에 없는 이름은 버리고, 같은 사람이 두 번 나오면 합친다."""
    merged: dict[str, list[str]] = {}
    for item in value if isinstance(value, list) else []:
        if not isinstance(item, dict) or not isinstance(item.get("speaker"), str):
            continue
        voice = _voice(item["speaker"].strip(), voices)
        if voice is None:
            log.warning("summary speaker dropped: not in the transcript")
            continue
        merged.setdefault(voice, []).extend(_texts(item.get("points"), MAX_SPEAKER_POINTS))
    return [
        SummarySpeakerPoints(diar_label=voice, points=_texts(points, MAX_SPEAKER_POINTS))
        for voice, points in merged.items()
        if points
    ]


def _map_indexes(
    parsed: _LlmSummaryResponse,
    ids: list[str],
    tag_candidates: list[str],
    voices: dict[str, str],
) -> SummaryResponse:
    """모델이 지목한 인덱스를 실제 id로 옮긴다. 범위 밖은 **자른다**.

    한때 여기서 PERMANENT로 거절했는데, mtg_16(발화 4개 · 그중 하나가 녹음의 72%)이
    그 판단을 뒤집었다: 모델은 줄 수가 아니라 내용으로 나누기 때문에 발화가 몇 개
    없고 내용이 길면 "index 10" 같은 없는 경계를 지목한다. 같은 회의를 네 번 돌려
    네 번 다 같은 자리에서 죽었다 — 재시도로 넘어갈 성질이 아니다. 경계 하나 때문에
    제목·불릿까지 통째로 잃는 대신 범위 안으로 접는다. 구간의 실제 시간은 어차피
    _resolve_segments가 DB 행에서 파생시키므로, 접힌 경계도 없는 시간을 만들지 않는다.
    """
    last = len(ids)
    segments: list[SummarySegmentCandidate] = []
    for seg in parsed.segments:
        start = min(max(seg.start_index, 1), last)
        end = min(max(seg.end_index, 1), last)
        segments.append(
            SummarySegmentCandidate(
                start_utterance_id=ids[start - 1],
                end_utterance_id=ids[end - 1],
                title=seg.title,
                bullets=list(seg.bullets),
            )
        )
    return SummaryResponse(
        topics=list(parsed.topics),
        segments=segments,
        overview=_one_text(parsed.overview),
        speaker_points=_speaker_points(parsed.speakers, voices),
        open_issues=_texts(parsed.open_issues, MAX_OPEN_ISSUES),
        suggested_tags=_pick_tags(parsed.tags, tag_candidates),
    )


def _strip_code_fence(content: str) -> str:
    """Models wrap JSON despite response_format."""
    text = content.strip()
    if not text.startswith("```"):
        return text
    body = text[3:].removesuffix("```")
    head, sep, rest = body.partition("\n")
    return rest if sep and not head.strip().startswith("{") else body


# 프롬프트에 싣는 것은 화자와 발화문뿐이다. mtg_22(624 utterance) 실측: 발화
# 텍스트 자체는 16,485자인데 직렬화된 프롬프트는 87,577자(44,863토큰)였다 — 81%가
# 스캐폴딩이라 4B 모델로도 prefill에만 285초가 걸렸고, 900초 HTTP 타임아웃을 생성
# 도중에 맞았다. 사라진 몫은 전부 모델이 쓸 일 없는 필드였다:
#   * start_ms/end_ms — 시스템 프롬프트가 타임스탬프 출력을 금지하고 있고, 실제
#     시간은 _resolve_segments가 DB 행에서 파생시킨다.
#   * 발화별 speaker_id — speaker_name과 중복이다. 이름이 없을 때만 화자 자리를 대신한다.
# 남은 두 필드를 JSON 객체 배열 대신 한 줄 텍스트로 싣는다(45,081자 → 22,617자).
# 회의록은 원래 `화자: 발화` 꼴이라 모델에게도 JSON 배열보다 자연스러운 형태다.
_SPEAKER_KEYS = ("speaker_name", "speaker_id")


def _render_transcript(utterances: list[dict[str, Any]]) -> str:
    lines: list[str] = []
    for index, utterance in enumerate(utterances, start=1):
        # 발화문 안의 개행은 접는다 — 한 utterance가 여러 줄이 되면 인덱스와 줄이
        # 어긋나 모델이 없는 경계를 지목한다
        text = " ".join(str(utterance.get("text") or "").split())
        speaker = _speaker_label(utterance)
        lines.append(f"{index} {speaker}: {text}" if speaker else f"{index}: {text}")
    # 고를 수 있는 인덱스를 마지막에 못 박는다 — 범위를 말해 주지 않으면 발화가
    # 4개뿐인 회의에서도 10을 지목한다(mtg_16). 발화 줄 **뒤에** 붙여 `<index> ...`
    # 줄 번호와 인덱스가 어긋나지 않게 한다.
    lines.append("")
    lines.append(f"Valid utterance indexes are 1..{len(utterances)}.")
    return "\n".join(lines)


# 출력 예산을 다 쓴 응답의 실측 원인은 반복 루프였다. 서버 기본값(temperature=0)으로는
# 같은 루프가 되풀이되므로 재시도만 이 값으로 부른다.
_RETRY_TEMPERATURE = 0.3


# 건너뛴 구간을 몇 번까지 더 물을지와, 빠진 것을 더 받을 때를 위해 진행률에 남겨 두는 자리(%).
_SKIPPED_ROUNDS = 2
_MISSING_FROM = 90
# 이만큼(1분 남짓) 말한 사람은 의견이 있다.
_SAID_CHARS = 500


def _unheard(
    written: list[dict[str, Any]], voices: dict[str, str], utterances: list[dict[str, Any]]
) -> list[str]:
    """말을 꽤 했는데 의견이 없는 사람들의 화자 표시.

    이름을 붙이기 전의 회의에서 한 사람만 따로 적고 나머지 셋은 "화자_모두"로 묶은 적이 있다.
전사에 없는 이름이라 셋의 의견이 모두 버려졌다.
    """
    said: dict[str, int] = {}
    for u in utterances:
        label = (_speaker_label(u) or "").strip()
        said[label] = said.get(label, 0) + len(u.get("text") or "")
    heard = {_voice(s["speaker"].strip(), voices) for s in written if s["points"]}
    return [n for n, voice in voices.items() if voice not in heard and said[n] >= _SAID_CHARS]


def _only_up(report: Callable[[int], None]) -> Callable[[int], None]:
    """더 묻는 것이 여럿이면 저마다 처음부터 센다. 뒤로 가는 진행률은 알리지 않는다."""
    highest = 0

    def tell(percent: int) -> None:
        nonlocal highest
        if percent > highest:
            highest = percent
            report(percent)

    return tell


def _between(report: Callable[[int], None], first: int, last: int) -> Callable[[int], None]:
    """답 하나의 진행률(1~99)을 전체의 first~last 사이로 옮겨 알린다."""
    return lambda percent: report(first + (last - first) * percent // 99)


# 답은 topics, segments, overview, speakers, open_issues 순서로 나오고 단락은 회의 순서대로다.
_SEGMENT = re.compile(r'"start_index"\s*:\s*(\d+)\s*,\s*"end_index"\s*:\s*(\d+)')
_CHARS_PER_PART = 300  # 단락 하나와 전체 요약의 보통 길이


def _written(text: str, utterances: int, voices: int) -> float:
    """지금까지의 답이 온 자리(0~1). 나누는 값은 실제 답 네 건의 글자 수 비율이다."""
    if '"open_issues"' in text:
        return 0.97
    _, found, people = text.partition('"speakers"')
    if found:
        return 0.73 + 0.24 * min(people.count('"speaker"') / max(voices, 1), 1)
    _, found, overview = text.partition('"overview"')
    if found:
        return 0.62 + 0.11 * min(len(overview) / _CHARS_PER_PART, 1)
    segments = list(_SEGMENT.finditer(text))
    if not segments:
        return 0.02
    start, end = int(segments[-1][1]) - 1, int(segments[-1][2])
    within = min((len(text) - segments[-1].end()) / _CHARS_PER_PART, 1)
    return 0.05 + 0.57 * min((start + (end - start) * within) / utterances, 1)


def _answer_tokens(prompt_tokens: int) -> float:
    """답의 길이 어림. 실측: 2,500토큰 회의 711~1,222토큰, 22,068토큰 회의 2,099토큰."""
    return 900 + prompt_tokens / 18


class SummaryClient:
    def __init__(
        self,
        base_url: str,
        api_key: str | None,
        timeout_seconds: float,
        max_tokens: int = 8192,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._timeout_seconds = timeout_seconds
        self._max_tokens = max_tokens
        #: 마지막으로 끝낸 요약 대화. 할 일 찾기가 이어서 묻는다.
        self.conversation: Conversation | None = None

    def summarize(
        self,
        *,
        model: str,
        utterances: list[dict[str, Any]],
        output_language: SummaryLanguage,
        tag_candidates: list[str] | None = None,
        on_progress: Callable[[int], None] | None = None,
    ) -> SummaryResponse:
        as_text = specs.is_turbo(model)
        parts = [utterances] if as_text else long_meeting.split(utterances)
        if len(parts) > 1:
            log.info("summary of a long meeting is made in %d parts", len(parts))
            answers = [
                self.summarize(
                    model=model,
                    utterances=part,
                    output_language=output_language,
                    tag_candidates=tag_candidates,
                    on_progress=long_meeting.share(on_progress, i, len(parts)),
                )
                for i, part in enumerate(parts)
            ]
            self.conversation = None
            return long_meeting.join(answers)
        ids = [u["id"] for u in utterances]
        candidates = list(tag_candidates or [])
        # 혼자 말한 녹음의 발언자별 의견은 전체 요약과 같은 말이라 부탁하지 않는다.
        voices = _voices(utterances)
        if len(voices) < 2:
            voices = {}
        user = transcript = _render_transcript(utterances)
        if as_text:
            user += summary_text.reach(len(ids), len(transcript))
        if candidates:
            user += "\n\nExisting tags: " + json.dumps(candidates, ensure_ascii=False)
        messages: list[dict[str, str]] = [
            {
                "role": "system",
                "content": _summary_system_prompt(
                    output_language,
                    with_tags=bool(candidates),
                    with_speakers=bool(voices),
                    as_text=as_text,
                ),
            },
            {"role": "user", "content": user},
        ]
        written = summary_text.written if as_text else _written
        progress = on_progress and AnswerProgress(
            _between(on_progress, 1, _MISSING_FROM) if as_text else on_progress,
            answer_tokens=_answer_tokens,
            written=lambda text: written(text, len(ids), len(voices)),
        )
        content, finish_reason = self._request(model=model, messages=messages, progress=progress)
        if finish_reason == "length":
            log.warning(
                "summary hit the %s-token budget — retrying once with temperature=%s",
                self._max_tokens,
                _RETRY_TEMPERATURE,
            )
            content, finish_reason = self._request(
                model=model,
                messages=messages,
                progress=progress,
                temperature=_RETRY_TEMPERATURE,
            )
        if finish_reason == "length":
            raise WorkerError(
                LLM_INVALID_RESPONSE,
                f"response hit the {self._max_tokens}-token max_tokens budget "
                f"before the JSON closed",
                ErrorKind.PERMANENT,
            )
        talk = [*messages, {"role": "assistant", "content": content}]
        try:
            if as_text:
                raw = summary_text.parse(content, len(ids))
                self._write_missing(model, talk, raw, utterances, voices, on_progress)
            else:
                raw = json.loads(close_up(_strip_code_fence(content)))
            parsed = _LlmSummaryResponse.model_validate(raw)
            response = _map_indexes(parsed, ids, candidates, voices)
        except ValueError as exc:  # JSONDecodeError와 pydantic.ValidationError도 여기 든다
            raise WorkerError(LLM_INVALID_RESPONSE, str(exc), ErrorKind.PERMANENT) from exc
        self.conversation = Conversation(model, transcript, talk)
        return response

    def _write_missing(
        self,
        model: str,
        talk: list[dict[str, str]],
        raw: dict[str, Any],
        utterances: list[dict[str, Any]],
        voices: dict[str, str],
        on_progress: Callable[[int], None] | None,
    ) -> None:
        """건너뛴 구간의 단락과 의견이 빠진 사람의 블록을 더 받아 `raw`에 넣는다.

        요약하던 대화(`talk`)에 이어 묻는다. 전사는 이미 읽었으므로 빠진 만큼 쓰는 시간만 든다.
        못 받아도 먼저 받은 요약은 그대로 쓴다.
        """
        report = on_progress and _only_up(_between(on_progress, _MISSING_FROM, 99))
        lengths = [len(str(u.get("text") or "")) for u in utterances]
        last = len(utterances)
        for _ in range(_SKIPPED_ROUNDS):
            gaps = summary_text.skipped(raw["segments"], lengths)
            if not gaps:
                break
            log.info("summary left out utterances %s — asking for them", gaps)
            asked = summary_text.ask_skipped(gaps, lengths)
            found = self._ask_more(model, talk, *asked, last, report)
            if found is None:
                return
            if not found["segments"]:
                break
            raw["segments"] = summary_text.fill(raw["segments"], found["segments"], gaps)
        people = _unheard(raw["speakers"], voices, utterances)
        if people:
            log.info("summary has nothing from %d speakers — asking for them", len(people))
            asked = summary_text.ask_unheard(people)
            found = self._ask_more(model, talk, *asked, last, report)
            raw["speakers"] += found["speakers"] if found else []

    def _ask_more(
        self,
        model: str,
        talk: list[dict[str, str]],
        question: str,
        blocks: int,
        last: int,
        report: Callable[[int], None] | None,
    ) -> dict[str, Any] | None:
        """대화에 이어 블록 `blocks`개쯤을 더 받는다. 묻고 답한 것은 `talk`에 남긴다."""
        asked = {"role": "user", "content": question}
        progress = report and AnswerProgress(
            report,
            answer_tokens=lambda _prompt_tokens: 130 * blocks,
            written=lambda text: summary_text.more_written(text, blocks),
        )
        try:
            content, finish_reason = self._request(
                model=model,
                messages=[*talk, asked],
                progress=progress,
                max_tokens=600 + 300 * blocks,
            )
        except WorkerError:
            log.warning("could not get the missing part of the summary", exc_info=True)
            return None
        talk += [asked, {"role": "assistant", "content": content}]
        if finish_reason == "length":  # 쓰다 만 마지막 줄은 버린다
            content = content.rpartition("\n")[0]
        return summary_text.read(content, last)

    def _request(
        self,
        *,
        model: str,
        messages: list[dict[str, str]],
        progress: AnswerProgress | None,
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> tuple[str, str | None]:
        payload = {
            "model": model,
            "messages": messages,
            # 런타임마다 읽는 키가 다르다: Ollama는 reasoning_effort를, mlx_lm.server는
            # chat_template_kwargs만 본다(CLI --chat-template-args 위에 덮어쓴다).
            # 안 읽는 키는 조용히 무시되므로 둘 다 보낸다. lens_client.py와 동일.
            "reasoning_effort": "none",
            "chat_template_kwargs": {"enable_thinking": False},
            # The server's own default (512 on mlx_lm.server) truncates the segments
            # array mid-string, which surfaces as an unparseable-JSON PERMANENT
            # failure — so the cap is stated here instead of inherited.
            "max_tokens": max_tokens or self._max_tokens,
        }
        if not specs.is_turbo(model):
            payload["response_format"] = {"type": "json_object"}
        if temperature is not None:
            payload["temperature"] = temperature
        return request_answer(
            payload,
            base_url=self._base_url,
            api_key=self._api_key,
            timeout_seconds=self._timeout_seconds,
            progress=progress,
        )
