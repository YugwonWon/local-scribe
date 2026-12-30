from datetime import date

import pytest

from localscribe_worker.spoken_date import spoken_date, spoken_deadline

TUESDAY = date(2026, 12, 29)


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("이번 주 금요일까지 시안을 올려 두겠습니다.", "2027-01-01"),
        ("이번주 목요일까지 하겠습니다.", "2026-12-31"),
        ("다음 주 월요일까지 초안 드릴게요.", "2027-01-04"),
        ("다다음 주 수요일에 봅시다.", "2027-01-13"),
        ("구형 기기 두 대로 목요일까지 확인해서 공유드리겠습니다.", "2026-12-31"),
        ("월요일에 공유하겠습니다.", "2027-01-04"),
        ("1월 15일까지 말씀드리겠습니다.", "2027-01-15"),
        ("오픈 날짜를 1월 18일 월요일 오전 10시로 바꾸겠습니다.", "2027-01-18"),
        ("1 월 8 일까지 돌리겠습니다.", "2027-01-08"),
        ("12월 21일까지였는데 아직입니다.", "2026-12-21"),
        ("1월 말까지 두세 곳이면 됩니다.", "2027-01-31"),
        ("네, 12일까지 쓰겠습니다.", "2027-01-12"),
        # 기한은 "까지"가 붙은 쪽이다
        ("1월 15일에 열려면 이번 주 금요일까지는 주셔야 해요.", "2027-01-01"),
    ],
)
def test_reads_the_date_that_was_said(text, expected):
    assert spoken_date(text, TUESDAY) == date.fromisoformat(expected)


@pytest.mark.parametrize(
    "text",
    [
        "네, 알겠습니다.",
        "오늘 안건이 좀 많습니다.",
        "지난주 금요일에 배포했어요.",
        "통계는 매주 월요일에 공유하겠습니다.",
        "3일이면 됩니다.",
        "2월 30일까지 하겠습니다.",
        "2주 뒤 금요일까지 하겠습니다.",
        "다음 달 5일까지 주세요.",
        "1월 둘째 주 월요일에 봅시다.",
        "1월 19일하고 1월 20일 이틀로 하시죠.",  # 어느 날인지 알 수 없다
    ],
)
def test_says_nothing_when_no_single_date_was_said(text):
    assert spoken_date(text, TUESDAY) is None


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("장소 계약은 제가 이번 주 목요일까지 하겠습니다. 계약금이 10%예요.", "2026-12-31"),
        ("1월 말까지 두세 곳이면 됩니다.", "2027-01-31"),
        ("1월 12일까지요? 네, 1월 12일까지 쓰겠습니다.", "2027-01-12"),
        ("1월 15일에 열려면 다음 주 금요일까지는 주셔야 해요.", "2027-01-08"),
    ],
)
def test_reads_a_deadline_that_was_said_clearly(text, expected):
    assert spoken_deadline(text, TUESDAY) == date.fromisoformat(expected)


@pytest.mark.parametrize(
    "text",
    [
        "관리자 화면은 1월 15일부터 의무로 하겠습니다.",
        "새 요금제는 2월 2일에 열겠습니다.",
        "다음 쪽 금요일까지 드리겠습니다.",  # "다음 주"를 잘못 받아 적었다
        "네, 12일까지 쓰겠습니다.",
        "문서는 1월 8일까지, 의무화는 1월 15일까지 하겠습니다.",
        "지난주 금요일까지였어요.",
        "매주 월요일까지 올려 주세요.",
    ],
)
def test_a_deadline_that_is_not_clear_is_left_to_the_model(text):
    assert spoken_deadline(text, TUESDAY) is None
