import json
import logging
import re
from calendar import monthrange
from collections.abc import Callable
from datetime import date, datetime, timedelta
from difflib import get_close_matches
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict

from . import long_meeting
from .contracts import LensCandidate, NonEmptyText, SummaryLanguage
from .errors import LLM_INVALID_RESPONSE, ErrorKind, WorkerError
from .korean_text import close_up
from .llm_answer import AnswerProgress, Conversation, request_answer
from .models import specs
from .output_language import output_language_instruction
from .spoken_date import spoken_date, spoken_deadline

log = logging.getLogger("localscribe_worker")

_TRANSCRIPT_FORMAT = (
    "You are given a meeting transcript. The Speakers section lists one speaker per "
    "line as `<speaker_id> <name>`. After it, each transcript line is one utterance, "
    "formatted as `<index> <speaker name>: <text>`, in chronological order. "
)
_JSON_FIELDS = (
    "Return a JSON object with only an items array. Each item must be an action, "
    "decision, or promise and have exactly these fields: kind, text, "
    "assignee_speaker_id (nullable), due_at (nullable), primary_index, "
    "supporting_indexes, confidence. "
)
_DEFINITIONS = (
    "An action is a task someone is asked to do or agrees to do. It also counts when someone "
    "answers in passing that they will finish, send, write, prepare or check something. "
    "A decision is a "
    "choice the participants settle on about what they will do next, such as "
    "adopting a plan, picking an option, or fixing a date, including the date of the "
    "next meeting; it must change what "
    "happens after the conversation. A promise is a commitment one speaker makes "
    "to another. Opinions, impressions, claims about the world, general "
    "observations, questions (including rhetorical ones), hypotheticals, jokes, "
    "and quotations are none of these, however firmly they are worded. "
)
_JSON_RULES = (
    "Recordings that are not working meetings, such as talk shows, lectures, "
    "interviews, podcasts, or casual chats, usually contain none; return an empty items array "
    "for them unless a participant explicitly commits to something. "
    "confidence is high, medium, or low: how sure you are that the item really is "
    "the stated kind. "
    "Choose the exact primary utterance. primary_index and "
    "every supporting index must be index values from the transcript, and "
    "assignee_speaker_id must be a speaker_id from the Speakers section (not a "
    "name) or null. Write due_at as a YYYY-MM-DD calendar date. When an utterance "
    'states a relative deadline ("today", "next Thursday"), look it up in the '
    "Meeting date, This week and Next week lines; if it cannot be resolved, "
    "use null. Do not "
    "speculate or return duplicates. "
)

# turbo-fieldfare(Gemma 4 26B)에는 한 건을 한 줄로 받는다. JSON으로는 한 건에 89토큰, 한 줄로는
# 30토큰이고(실측), JSON이 깨져 전사를 처음부터 다시 읽는 일도 없다. 확신도는 늘
# high라고만 답해서 묻지 않는다.
# 번호가 둘째 칸이면 담당자가 있는 줄에서 번호를 빼먹곤 해서 맨 앞에 둔다.
_LINE = "<index> | <kind> | <speaker_id> | <due date> | <text>"
# 회의를 주제별로 끊어 훑게 한다. 한 번에 적으라고 하면 짧은 합의("그렇게 하죠")를 지나쳤고, 앞의 긴
# 대화가 업무 회의가 아니면 뒤에 붙은 업무 회의까지 NONE으로 답했다.
_LINE_RULES = (
    "Go through the transcript part by part, from the first utterance to the last. A part is one "
    "topic, at most 40 utterances. Judge each part on its own: a long talk can be followed by a "
    "short working meeting. Start each part with the line `# <first index>-<last index>`, then "
    f"write one line per item in it, in order, as `{_LINE}`, or NONE. Write nothing else. "
    "index is the index of the one utterance that states the item. kind is action or decision; a "
    "promise is written as an action. "
)
# 날짜는 들은 말로 적게 하고 계산은 _due_date가 한다. 달력을 주면 옮겨 적다가 숫자를 틀리고, 회의
# 날짜만 주면 스스로 세다가 틀린다. 그래서 이 물음에는 회의 날짜가 없다.
_LINE_FIELDS = (
    "A part that is not a working meeting, such as a talk show, lecture, interview, podcast or "
    "casual chat, usually contains none unless a participant explicitly commits to something. "
    "speaker_id is the person who has to do it, a speaker_id from the Speakers section (not a "
    "name), or - for a decision and when nobody is named. due date is the day the utterances say "
    "for it, in these words: `today`, `tomorrow`, `this Fri` or `next Fri` for a day of this or "
    "next week (Mon Tue Wed Thu Fri Sat Sun), `MM-DD` when a month and a day are said, `15th` "
    "when only the day of the month is said, or - when no day is said. text is one short "
    "sentence. "
    "Do not speculate or write duplicates. When there are no items, write only NONE. "
)

# 요약을 끝낸 대화에 이어서 묻는 말. 전사는 이미 앞에 있으므로 다시 싣지 않는다.
_FOLLOW_UP = (
    "Now do a separate task on the same transcript: list the actions, decisions and promises "
    "made in it. The Speakers section below lists one speaker per line as "
    "`<speaker_id> <name>`. "
)

# 프롬프트가 결정의 정의를 주지 않던 판에서는 토크쇼 녹음(mtg_25) 하나에서 "결정"이
# 12건 나왔고 전부 의견·질문이었다("말이 많으면 손해인가" 등). 정의와 "회의가 아니면
# 0건" 지시를 넣고, 모델 스스로 low라고 답한 항목은 저장하지 않는다 — 렌즈는 0건이면
# 섹션이 사라지는 확장 레이어라, 애매한 항목을 남기는 것보다 버리는 쪽이 싸다.
_DROPPED_CONFIDENCE = "low"


def _task(as_text: bool, output_language: SummaryLanguage) -> str:
    before, after = (_LINE_RULES, _LINE_FIELDS) if as_text else (_JSON_FIELDS, _JSON_RULES)
    return before + _DEFINITIONS + after + output_language_instruction("text", output_language)


# 프롬프트에 싣는 것은 인덱스, 화자, 발화문뿐이다. DB 행을 통째로
# json.dumps 하던 예전 형식은 회의록 자체보다 스캐폴딩이 훨씬 컸다 — mtg_10(778
# utterance)이 119,563자, mtg_3(997)이 236,484자였고 둘 다 LLM 타임아웃으로 죽었다.
# 빠진 필드는 모델이 쓸 일이 없는 것들이다:
#   * start_ms/end_ms — 렌즈 항목에 시간 필드가 없다. due_at은 발화 내용에서 오는
#     달력 날짜지 녹음 내 오프셋이 아니다.
#   * 발화별 speaker_id — 화자 이름과 중복이다. 이름이 없을 때만 화자 자리를
#     대신한다. 단, 진짜 spk id는 머리의 Speakers 명단에만 한 번씩 싣는다 —
#     assignee_speaker_id가 SpeakerId 패턴(`spk_...`)을 요구해서, 이름만 보낸
#     첫 판(job_131, named 화자 2명인 mtg_21)에서는 assignee가 구조적으로 전부
#     NULL이 됐다. 명단은 화자 수(2~12행)만큼이라 크기 문제가 없고, 모델이 수백
#     개 id를 베끼는 게 아니라 짧은 목록에서 고르므로 id 조작 위험도 낮다.
# 같은 형식으로 mtg_10은 39,238자, mtg_22는 25,845자가 된다.
#
# utterance는 id가 아니라 1-based 인덱스로 지목한다 — summary_client와 같은
# 이유, 이번엔 실측으로. 진짜 id를 실은 판에서 모델이 utt_2657/utt_2659 사이를
# 숫자 보간해 프롬프트에 없는 utt_2658(transcribe_failed로 걸러진 행)을
# 지목했고, all-or-nothing 검증이 mtg_1 추출 전체를 invalid_lens_candidate로
# 떨궜다. temperature=0이라 재실행해도 같은 실패다. 연속 정수는 보간해도 항상
# 실존 utterance에 떨어진다. 실제 id로의 역매핑은 이 클라이언트가 한다.
_SPEAKER_KEYS = ("speaker_name", "speaker_id")


def _due_at_or_none(v: Any) -> Any:
    """파싱되지 않는 마감일은 그 항목만 마감일 없음으로 떨군다.

    모델은 "오늘"·"목요일"·"22 일" 같은 상대 표현을 그대로 낸다. 예전에는 이 한
    필드가 _LlmLensResponse 전체 검증을 깨서 추출 run이 통째로
    llm_invalid_response(PERMANENT)로 죽었다.

    값을 고쳐 살리는 관대화는 due_at·confidence·assignee에만 준다. 모르는 kind와 범위 밖
    primary_index는 고치지 않고 **그 항목만** 버린다(_drop_unknown_kinds, _map_indexes) —
    인덱스 조작은 없는 발화를 근거로 지목하는 문제라 조용히 넘기면 안 된다. primary_index가
    없거나 정수로 읽히지 않으면 응답 전체가 검증에서 거절된다.
    """
    if v is None or isinstance(v, date):
        return v
    if isinstance(v, str):
        s = v.strip()
        try:
            return date.fromisoformat(s)
        except ValueError:
            pass
        try:
            # 모델이 날짜 대신 ISO datetime을 내는 일이 잦다. date.fromisoformat은
            # 그걸 받지 않으므로(3.12에서 ValueError) 여기서 한 번 더 시도한다 —
            # 관대화는 파싱 안 되는 값을 흡수하라는 것이지, 파싱되는 값을 버리라는
            # 것이 아니다.
            return datetime.fromisoformat(s).date()
        except ValueError:
            return None
    return None


def _confidence_or_none(v: Any) -> Any:
    if isinstance(v, str) and v.strip().lower() in {"high", "medium", "low"}:
        return v.strip().lower()
    return None


_KINDS = frozenset({"action", "decision", "promise"})


def _kind_text(v: Any) -> str:
    return v.strip().lower() if isinstance(v, str) else ""


def _drop_unknown_kinds(items: Any) -> Any:
    """모르는 kind의 항목은 **검증 전에** 그 항목만 버린다.

    결정·할 일이 없는 토론 녹음에서 모델이 "없다"를 `{"kind": "none"}` 항목으로
    냈고(Qwen3.5-4B), Literal 검증이 응답 전체를 거절해 멀쩡한 항목까지 run째
    PERMANENT로 죽었다. 검증 뒤에 거르면 text·primary_index가 없는 맨 `{"kind": "none"}`이
    다시 응답 전체를 거절하므로 원본 dict에서 거른다. dict가 아닌 항목은 검증이 거절하게 둔다.
    """
    if not isinstance(items, list):
        return items
    kept = []
    for item in items:
        if isinstance(item, dict) and _kind_text(item.get("kind")) not in _KINDS:
            log.warning("lens item dropped: unknown kind %r", item.get("kind"))
            continue
        kept.append(item)
    return kept


def _assignee_text(v: Any) -> Any:
    return v if isinstance(v, str) else None


class _LlmLensItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Annotated[Literal["action", "decision", "promise"], BeforeValidator(_kind_text)]
    text: NonEmptyText
    # nullable 두 필드는 기본값 None — response_format이 로컬 런타임에서 권고사항이라
    # 모델이 null 필드를 통째로 생략한다(contracts.LensCandidate와 같은 이유).
    assignee_speaker_id: Annotated[str | None, BeforeValidator(_assignee_text)] = None
    due_at: Annotated[date | None, BeforeValidator(_due_at_or_none)] = None
    primary_index: int
    supporting_indexes: list[int] = []
    confidence: Annotated[
        Literal["high", "medium", "low"] | None, BeforeValidator(_confidence_or_none)
    ] = None


class _LlmLensResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[_LlmLensItem] = []


_MISSPELT_ID = re.compile(r"spk\D*([1-9]\d*)", re.IGNORECASE)


def _assignee(said: str | None, roster: frozenset[str]) -> str | None:
    """명단에 있는 담당자. 번호 앞에 글자가 끼었을 뿐이면("spk_s2") 그 번호의 사람이다."""
    if said is None or said in roster:
        return said
    m = _MISSPELT_ID.fullmatch(said.strip())
    if m and f"spk_{m[1]}" in roster:
        return f"spk_{m[1]}"
    log.warning("lens item assignee cleared: %r is not in the speaker roster", said)
    return None


def _map_indexes(
    parsed: _LlmLensResponse, ids: list[str], roster: frozenset[str]
) -> list[LensCandidate]:
    """모델이 지목한 인덱스를 실제 id로 옮긴다. 범위 밖은 **그 항목만** 버린다.

    한때 범위 밖 인덱스 하나가 추출 run 전체를 PERMANENT로 죽였다. 두 가지가 그
    판단을 뒤집었다:

    * 요약 쪽에서 같은 실패가 실제로 났다 — mtg_16(발화 4개)에서 모델이 "index 10"을
      지목했고 네 번 재시도해서 네 번 다 같은 자리에서 죽었다. 모델은 줄 수가 아니라
      내용으로 나누므로, 발화가 몇 개 없고 내용이 길면 이 어긋남은 구조적이다.
    * all-or-nothing은 이 파일이 이미 한 번 물린 함정이다 — mtg_1의 job_3에서 파싱
      안 되는 날짜 6개가 멀쩡한 항목 10건을 통째로 날렸고, due_at은 그래서 항목 단위
      관대화로 바뀌었다. 인덱스도 같은 모양의 문제다.

    다만 요약처럼 **범위 안으로 접지는 않는다**. 렌즈의 primary는 "이 발화가 근거다"
    라는 지목이라, 접으면 엉뚱한 발화에 주장을 붙이게 되고 UI의 근거 점프가 관계없는
    곳으로 간다. 근거로 쓸 수 없으면 그 항목을 버리는 게 맞다. supporting은 선택
    항목이라(기본값 []) 범위 밖인 것만 빼고 항목은 살린다.

    모르는 kind도 그 항목만 버린다(검증 전에, _drop_unknown_kinds). 담당자는 다르다:
    프롬프트의 Speakers 명단(`roster`)에 없는 id는 담당자 없음으로 두고 항목은 살린다.
이름 없는 화자는 이름이 `Speaker_NNN`, id가 `spk_N`이라 모델이 이름에서
    `spk_098`을 지어냈다(Gemma 4).
    형식만 맞고 명단에 없는 `spk_98`은 persist의 회원 검사가 run째 죽이므로 정규식이 아니라
    명단과 대조한다. persist의 검사는 안전망으로 남는다.
    """
    candidates: list[LensCandidate] = []
    for item in parsed.items:
        if item.confidence == _DROPPED_CONFIDENCE:
            log.info("lens item dropped: model rated it low confidence (%s)", item.kind)
            continue
        if not 1 <= item.primary_index <= len(ids):
            log.warning(
                "lens item dropped: primary_index %s is outside 1..%s",
                item.primary_index,
                len(ids),
            )
            continue
        supporting = [i for i in item.supporting_indexes if 1 <= i <= len(ids)]
        candidates.append(
            LensCandidate(
                kind=item.kind,
                text=item.text,
                assignee_speaker_id=_assignee(item.assignee_speaker_id, roster),
                due_at=item.due_at,
                primary_utterance_id=ids[item.primary_index - 1],
                supporting_utterance_ids=[ids[i - 1] for i in supporting],
                confidence=item.confidence,
            )
        )
    return candidates


def _render_speakers(utterances: list[dict[str, Any]]) -> str:
    seen: dict[str, str] = {}
    for utterance in utterances:
        speaker_id = utterance.get("speaker_id")
        if not speaker_id or speaker_id in seen:
            continue
        name = " ".join(str(utterance.get("speaker_name") or "").split())
        seen[speaker_id] = f"{speaker_id} {name}" if name else str(speaker_id)
    return "\n".join(seen.values())


def _render_transcript(utterances: list[dict[str, Any]]) -> str:
    lines: list[str] = []
    for index, utterance in enumerate(utterances, start=1):
        # 발화문 안의 개행은 접는다 — 한 utterance가 여러 줄이 되면 인덱스와 줄이
        # 어긋나 모델이 없는 경계를 지목한다
        text = " ".join(str(utterance.get("text") or "").split())
        speaker = next((utterance[k] for k in _SPEAKER_KEYS if utterance.get(k)), None)
        lines.append(f"{index} {speaker}: {text}" if speaker else f"{index}: {text}")
    # 고를 수 있는 인덱스를 마지막에 못 박는다 — 범위를 말해 주지 않으면 모델이 없는
    # 번호를 지목한다(요약 쪽 mtg_16). 발화 줄 **뒤에** 붙여 줄 번호와 어긋나지 않게 한다.
    lines.append("")
    lines.append(f"Valid utterance indexes are 1..{len(utterances)}.")
    return "\n".join(lines)


_DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def _render_dates(day: date) -> str:
    """회의 날짜와 그 주, 다음 주의 달력.

    날짜만 주면 요일을 세다가 틀린다: 화요일 회의에서 "이번 주 금요일"을 목요일이나 토요일로
    적었다(실측).
    """

    def week(monday: date) -> str:
        return ", ".join(f"{name} {monday + timedelta(i)}" for i, name in enumerate(_DAYS))

    monday = day - timedelta(day.weekday())
    return (
        f"Meeting date: {_DAYS[day.weekday()]} {day}\n"
        f"This week: {week(monday)}\n"
        f"Next week: {week(monday + timedelta(7))}"
    )


def _render_facts(utterances: list[dict[str, Any]], meeting_date: date | None) -> list[str]:
    """전사에 없는 사실 — 회의 날짜와 화자 명단."""
    facts = []
    if meeting_date is not None:
        # 존 이름은 싣지 않는다 — 날짜는 이미 meeting_timezone으로 환산돼서 온다.
        facts.append(_render_dates(meeting_date))
    if speakers := _render_speakers(utterances):
        facts.append(f"Speakers:\n{speakers}")
    return facts


# JSON의 primary_index, 한 줄 답의 첫 칸, 또는 훑기 시작한 부분의 첫 번호
_INDEX = re.compile(r'"primary_index"\s*:\s*(\d+)|^(?:# )?(\d+)(?:-| \|)', re.MULTILINE)


def _written(text: str, utterances: int) -> float:
    """지금까지의 답이 온 자리(0~1). 모델은 대체로 회의 순서대로 적는다."""
    seen = [int(m[m.lastindex or 0]) for m in _INDEX.finditer(text)]
    return min(max(seen, default=0) / max(utterances, 1), 1)


def _or_none(cell: str) -> str | None:
    return None if cell.lower() in {"", "-", "none", "null"} else cell


_DUE_WEEKDAY = re.compile(rf"(?:(last|this|next) )?({'|'.join(_DAYS)})", re.IGNORECASE)
_DUE_DATE = re.compile(r"(?:(\d{4})-)?(\d{1,2})(?:-|월 ?)(\d{1,2}|end|말)", re.IGNORECASE)
_DUE_DAY = re.compile(r"(\d{1,2})(?:st|nd|rd|th|일)", re.IGNORECASE)


def _due_date(cell: str, meeting_date: date | None) -> date | None:
    """날짜 칸의 말을 날짜로 바꾼다. 앞뒤에 엉뚱한 글자가 붙어도 읽는다."""
    if meeting_date is None:
        return None
    for word, ahead in (("today", 0), ("tomorrow", 1)):
        if word in cell.lower():
            return meeting_date + timedelta(ahead)
    if m := _DUE_WEEKDAY.search(cell):
        week, days = m[1] and m[1].lower(), _DAYS.index(m[2].capitalize()) - meeting_date.weekday()
        if week == "last":  # 이미 지난 일을 말한 것이다
            return None
        if week is None:  # 요일만 적었으면 다가오는 그 요일이다
            days %= 7
        return meeting_date + timedelta(days + 7 * (week == "next"))
    if m := _DUE_DATE.search(cell):
        # 연도는 묻지 않는다. 12월 회의의 01-15는 다음 해이고, 얼마 전 날짜는 지난 기한이다.
        years = [int(m[1])] if m[1] else [meeting_date.year, meeting_date.year + 1]
        days = [_day(year, int(m[2]), m[3]) for year in years]
        return next((d for d in days if d and (m[1] or d >= meeting_date - timedelta(30))), None)
    if m := _DUE_DAY.search(cell):
        # "15일까지"는 다가오는 15일이다. 31일이 없는 달은 건너뛴다.
        months = [divmod(meeting_date.month - 1 + ahead, 12) for ahead in range(3)]
        days = [_day(meeting_date.year + years, month + 1, m[1]) for years, month in months]
        return next((d for d in days if d and d >= meeting_date), None)
    return None


def _day(year: int, month: int, day: str) -> date | None:
    """없는 날이면 None. "1월 말까지"를 모델은 `01-end`로 적는다."""
    try:
        return date(year, month, int(day) if day.isdigit() else monthrange(year, month)[1])
    except ValueError:
        return None


_LINE_INDEX = re.compile(r"\D{0,3}(\d+)\D{0,3}")  # spk_1은 자리를 바꿔 쓴 화자 번호다
_PART = re.compile(r"#+ *\d+.*|NONE\W*", re.IGNORECASE)


def _parse_lines(text: str, meeting_date: date | None) -> dict:
    """한 줄 답을 JSON 답과 같은 모양으로 바꾼다. 모양이 다른 줄은 그 줄만 버린다.

    모델이 가끔 엉뚱한 글자를 쓰므로(summary_text 참고) 번호와 종류는 알아볼 수 있으면 받는다.
    담당과 기한이 둘 다 없는 결정은 "-"를 하나만 적곤 한다(53분 회의에서 32줄 중 14줄).
    """
    lines = [x for x in (raw.strip("`|*- \t") for raw in text.splitlines()) if x]
    rest = [x for x in lines if not _PART.fullmatch(x)]
    items = []
    for line in rest:
        cells = [cell.strip() for cell in line.split("|", 4)]
        number = _LINE_INDEX.fullmatch(cells[0]) if len(cells) >= 3 else None
        if number is None:
            continue
        _, kind, *who_and_when, item_text = cells
        if len(who_and_when) < 2:
            left = "".join(who_and_when)
            who_and_when = [left, "-"] if _MISSPELT_ID.fullmatch(left) else ["-", left]
        speaker_id, due = who_and_when
        kind = next(iter(get_close_matches(kind.lower(), sorted(_KINDS), 1)), kind)
        items.append(
            {
                # 맡은 일을 "할 일"로 적으라고 해도 어떤 회의에서는 모두 "약속"으로 적는다.
                "kind": "action" if kind == "promise" else kind,
                "text": item_text,
                "assignee_speaker_id": _or_none(speaker_id),
                "due_at": _due_date(due, meeting_date),
                "primary_index": int(number[1]),
            }
        )
    if dropped := len(rest) - len(items):
        log.warning("%d lens line(s) dropped: not in the asked layout", dropped)
        # 할 일이 없는 회의와 답을 하나도 못 읽은 회의는 다르다.
        if not items and (len(rest) == len(lines) or any("|" in x for x in rest)):
            raise ValueError("no line of the answer is in the asked layout")
    # 같은 줄을 되풀이해 쓰다가 잘리기도 하고, 회의 끝에 다시 말한 할 일을 한 번 더 적기도 한다.
    said: dict[tuple, dict] = {}
    for item in items:
        said.setdefault(tuple(item[k] for k in item if k != "primary_index"), item)
    return {"items": list(said.values())}


def _due_as_spoken(
    items: list[LensCandidate], utterances: list[dict[str, Any]], meeting_date: date, as_text: bool
) -> list[LensCandidate]:
    """모델이 적은 기한을 근거 발화에 나온 날짜로 바로잡는다.

    발화가 분명히 말한 기한은 모델이 빠뜨렸어도 적는다. 그런 발화가 근거인 23건을 보니
    21건은 이미 같았고, 다른 2건은 발화가 맞았다. 분명하지 않은 날짜는 JSON으로 답하는 모델이 기한을
    적은 항목에만 쓴다.
    """
    texts = {u["id"]: str(u.get("text") or "") for u in utterances}
    fixed = []
    for item in items:
        said = texts[item.primary_utterance_id]
        due = spoken_deadline(said, meeting_date)
        if due is None and item.due_at and not as_text:
            due = spoken_date(said, meeting_date)
        fixed.append(item.model_copy(update={"due_at": due}) if due else item)
    return fixed


def _strip_code_fence(content: str) -> str:
    """Models wrap JSON despite response_format."""
    text = content.strip()
    if not text.startswith("```"):
        return text
    body = text[3:].removesuffix("```")
    head, sep, rest = body.partition("\n")
    return rest if sep and not head.strip().startswith("{") else body


class LensClient:
    def __init__(
        self,
        base_url: str,
        api_key: str | None,
        timeout_seconds: float,
        max_tokens: int,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._timeout_seconds = timeout_seconds
        self._max_tokens = max_tokens

    def extract(
        self,
        *,
        model: str,
        utterances: list[dict[str, Any]],
        meeting_date: date | None = None,
        output_language: SummaryLanguage,
        on_progress: Callable[[int], None] | None = None,
        after: Conversation | None = None,
    ) -> list[LensCandidate]:
        """`after`는 같은 서버가 방금 끝낸 요약 대화다. 이어서 물으면 전사를 다시 읽지 않는다.

        turbo-fieldfare에서만 잇는다. 읽는 데 가장 오래 걸리는 엔진이고, 잇는 물음으로 시험한 것도
        이 모델뿐이다.
        """
        as_text = specs.is_turbo(model)
        parts = [utterances] if as_text else long_meeting.split(utterances)
        if len(parts) > 1:
            return [
                item
                for i, part in enumerate(parts)
                for item in self.extract(
                    model=model,
                    utterances=part,
                    meeting_date=meeting_date,
                    output_language=output_language,
                    on_progress=long_meeting.share(on_progress, i, len(parts)),
                )
            ]
        ids = [u["id"] for u in utterances]
        task = _task(as_text, output_language)
        facts = _render_facts(utterances, None if as_text else meeting_date)
        transcript = _render_transcript(utterances)
        continues = as_text and after is not None and after.model == model
        if continues and after.transcript == transcript:
            question = "\n\n".join([_FOLLOW_UP + task, *facts])
            messages = [*after.messages, {"role": "user", "content": question}]
        else:
            # 그 사이 이름이나 발화를 고쳤으면 대화의 전사가 옛것이다. 처음부터 읽힌다.
            messages = [
                {"role": "system", "content": _TRANSCRIPT_FORMAT + task},
                {"role": "user", "content": "\n\n".join([*facts, transcript])},
            ]
        payload = {
            "model": model,
            "messages": messages,
            # Reasoning models spend minutes thinking before emitting the items
            # array. Extraction needs the answer, not the deliberation. Two keys
            # because runtimes disagree on which one they read: Ollama honors
            # reasoning_effort, mlx_lm.server ignores it and only merges
            # chat_template_kwargs over its --chat-template-args default.
            # An unread key is silently dropped, so sending both is safe.
            "reasoning_effort": "none",
            "chat_template_kwargs": {"enable_thinking": False},
            # The server's own default (512 on mlx_lm.server) truncates the items
            # array mid-string, which surfaces as an unparseable-JSON PERMANENT
            # failure — so the cap is stated here instead of inherited.
            "max_tokens": self._max_tokens,
        }
        if not as_text:
            payload["response_format"] = {"type": "json_object"}
        content, finish_reason = request_answer(
            payload,
            base_url=self._base_url,
            api_key=self._api_key,
            timeout_seconds=self._timeout_seconds,
            progress=on_progress
            and AnswerProgress(
                on_progress,
                answer_tokens=lambda _prompt_tokens: 200 if as_text else 500,
                written=lambda text: _written(text, len(ids)),
            ),
        )

        if finish_reason == "length" and as_text:
            # 줄 형식은 잘려도 앞줄이 온전하다. 쓰다 만 마지막 줄만 버린다.
            log.warning("lens answer was cut off — keeping the lines before the cut")
            content = content.rpartition("\n")[0]
        elif finish_reason == "length":
            # 잘린 items 배열은 "Invalid JSON: expected `,` or `}`"로 나타나서 모델의
            # 포맷 버그처럼 보인다. 실제 원인인 예산 소진을 이름으로 밝힌다.
            raise WorkerError(
                LLM_INVALID_RESPONSE,
                f"response hit the {self._max_tokens}-token max_tokens budget "
                f"before the JSON closed",
                ErrorKind.PERMANENT,
            )

        try:
            parsed = (
                _parse_lines(content, meeting_date)
                if as_text
                else json.loads(close_up(_strip_code_fence(content)))
            )
            # response_format is advisory for local runtimes, so a model may emit the
            # items array on its own instead of the wrapper object.
            if isinstance(parsed, list):
                parsed = {"items": parsed}
            if isinstance(parsed, dict) and "items" in parsed:
                parsed = {**parsed, "items": _drop_unknown_kinds(parsed["items"])}
            roster = frozenset(u["speaker_id"] for u in utterances if u.get("speaker_id"))
            found = _map_indexes(_LlmLensResponse.model_validate(parsed), ids, roster)
            if meeting_date is None:
                return found
            return _due_as_spoken(found, utterances, meeting_date, as_text)
        except ValueError as exc:  # JSONDecodeError와 pydantic.ValidationError도 여기 든다
            raise WorkerError(LLM_INVALID_RESPONSE, str(exc), ErrorKind.PERMANENT) from exc
