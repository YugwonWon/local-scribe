"""발화에 나온 한국어 요일과 날짜를 달력 날짜로 바꾼다.

JSON으로 답하는 작은 모델(Qwen3.5 4B)은 두 주 치 달력을 받고도 요일을 하루씩 틀린다. 화요일 회의의
"이번 주 금요일까지"를 목요일로 적었다. 그래서 그 모델이 적은 기한은 근거 발화에서 다시
읽는다. "오늘"은 잘 맞히고, "오늘 안건은"처럼 기한이 아닌 때가 많아 읽지 않는다.
turbo-fieldfare는 들은 말로 적게 하면(`lens_client`) 대체로 맞는다. 발화에서 다시 읽는 쪽이 더
틀리기도 해서("1월 15일부터"를 다른 할 일의 기한으로 읽는다) 분명히 말한 기한만 따른다
(`spoken_deadline`).
"""

from __future__ import annotations

import re
from calendar import monthrange
from datetime import date, timedelta

_WEEKDAYS = "월화수목금토일"
_SPOKEN = re.compile(
    r"(?P<month>\d{1,2}) ?월 ?(?:(?P<day>\d{1,2}) ?일|(?P<end>말))(?:[ ,]*[월화수목금토일]요일)?"
    r"|(?:(?P<week>지난|저번|매|이번|금|다다음|다음|차) ?주 ?)?(?P<weekday>[월화수목금토일])요일"
    r"|(?P<only_day>\d{1,2}) ?일(?=까지)"
)
#: 요일이나 날 바로 앞에 이것이 오면 여기서 읽을 수 없는 날이다:
#: "2주 뒤 금요일", "둘째 주 월요일", "다음 달 5일"
_COUNTED_FROM = ("주", "뒤", "후", "달")
_WEEKS = {"이번": 0, "금": 0, "다음": 7, "차": 7, "다다음": 14}
#: 이만큼 지난 날짜까지는 지난 기한으로 본다. 더 지난 달과 날은 다음 해를 말한 것이다.
_PAST_DAYS = 30


def spoken_date(text: str, meeting_date: date) -> date | None:
    """`text`가 말하는 기한. 날짜가 없거나 어느 것인지 분명하지 않으면 None."""
    dates: set[date] = set()
    until: set[date] = set()
    for m in _SPOKEN.finditer(text):
        alone = m["week"] is None and m["month"] is None
        if alone and text[: m.start()].rstrip().endswith(_COUNTED_FROM):
            return None
        found = _resolve(m, meeting_date)
        if found is None:
            continue
        dates.add(found)
        if text[m.end() :].lstrip().startswith("까지"):
            until.add(found)
    candidates = until or dates
    return candidates.pop() if len(candidates) == 1 else None


def spoken_deadline(text: str, meeting_date: date) -> date | None:
    """`text`가 주나 달까지 분명히 말한 기한("이번 주 목요일까지"). 기한이 둘 이상이면 None.

    요일만 있으면 믿지 않는다. "다음 주 금요일까지"가 "다음 쪽 금요일까지"로 잘못 전사되기도 한다.
    """
    until = [m for m in _SPOKEN.finditer(text) if text[m.end() :].lstrip().startswith("까지")]
    dates = {_resolve(m, meeting_date) for m in until}
    clear = all(m["week"] or m["month"] for m in until)
    return dates.pop() if clear and len(dates) == 1 else None


def _resolve(m: re.Match[str], today: date) -> date | None:
    if m["weekday"]:
        days = _WEEKDAYS.index(m["weekday"]) - today.weekday()
        if m["week"] is None:  # 요일만 말했으면 다가오는 그 요일이다
            return today + timedelta(days % 7)
        # 지난주는 이미 지난 일이고, 매주는 날짜가 아니다
        ahead = _WEEKS.get(m["week"])
        return None if ahead is None else today + timedelta(days + ahead)
    if m["month"]:
        found = [_day(year, int(m["month"]), m["day"]) for year in (today.year, today.year + 1)]
        return next((d for d in found if d and d >= today - timedelta(_PAST_DAYS)), None)
    # "15일까지"는 다가오는 15일이다. 31일이 없는 달은 건너뛴다.
    months = [divmod(today.month - 1 + ahead, 12) for ahead in range(3)]
    found = [_day(today.year + years, month + 1, m["only_day"]) for years, month in months]
    return next((d for d in found if d and d >= today), None)


def _day(year: int, month: int, day: str | None) -> date | None:
    """없는 날이면 None. `day`가 없으면 그 달의 마지막 날이다."""
    try:
        return date(year, month, int(day) if day else monthrange(year, month)[1])
    except ValueError:
        return None
