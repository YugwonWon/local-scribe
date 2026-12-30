import json

import pytest

from localscribe_worker.korean_text import close_up
from localscribe_worker.lens_client import LensClient
from localscribe_worker.summary_client import SummaryClient
from tests.test_summary_client import _mount, _ok


@pytest.mark.parametrize(
    ("said", "expected"),
    [
        ("새 요금제 2 월 2 일 출시.", "새 요금제 2월 2일 출시."),
        ("문의 140 건, 3 단계로 축소, 월 45 만 원", "문의 140건, 3단계로 축소, 월 45만 원"),
        ("AI 가 만든 초안을 API 로 보냄", "AI가 만든 초안을 API로 보냄"),
        ("할인율 20% 를 적용함", "할인율 20%를 적용함"),
        ("만족도는 4 점이며 장소가 4분의 1 임.", "만족도는 4점이며 장소가 4분의 1임."),
        ("15일에서 3월 12로 변경, 1 월 5 까지", "15일에서 3월 12일로 변경, 1월 5일까지"),
        # 띄어 써야 하는 것은 그대로 둔다
        ("클로드 페이블 5 실전 가이드", "클로드 페이블 5 실전 가이드"),
        ("AI 이용 규칙과 PC 도입", "AI 이용 규칙과 PC 도입"),
        ("후보 3 시안 검토, 안건 2 일정 조정", "후보 3 시안 검토, 안건 2 일정 조정"),
        ("1월 5만 건, 3월 2주 차, 2월 12명, 4월 1차", "1월 5만 건, 3월 2주 차, 2월 12명, 4월 1차"),
    ],
)
def test_units_and_particles_are_closed_up(said, expected):
    assert close_up(said) == expected


def test_the_small_models_answers_are_closed_up(monkeypatch):
    rows = [{"id": "utt_1", "text": "2월 2일에 열죠"}]
    segment = {"start_index": 1, "end_index": 1, "title": "2 월 출시", "bullets": ["2 일로 정함"]}
    item = {"kind": "decision", "text": "2 월 2 일에 출시함", "primary_index": 1}
    answers = [{"topics": [], "segments": [segment]}, {"items": [item]}]
    _mount(monkeypatch, lambda url, kw: _ok(json.dumps(answers.pop(0), ensure_ascii=False)))
    ask = {"model": "qwen", "utterances": rows, "output_language": "ko"}
    out = SummaryClient("http://x", None, 5.0).summarize(**ask)
    assert (out.segments[0].title, out.segments[0].bullets) == ("2월 출시", ["2일로 정함"])
    found = LensClient("http://x", None, 5.0, 8192).extract(**ask)
    assert found[0].text == "2월 2일에 출시함"
