"""긴 회의를 나눠 묻고 합치는 길 (`long_meeting.py`와 그것을 쓰는 두 클라이언트)."""

import json
import re

import pytest

from localscribe_worker import long_meeting
from localscribe_worker.contracts import SummaryResponse
from localscribe_worker.lens_client import LensClient
from localscribe_worker.summary_client import SummaryClient
from tests.test_summary_client import _mount, _ok

QWEN = "mlx-community/Qwen3.5-4B-8bit"
TURBO = "turbo-fieldfare/gemma-4-26b-a4b-it"


def _meeting(count, chars=1_000):
    return [
        {"id": f"utt_{i}", "diar_label": f"S{i % 2}", "speaker_id": f"spk_{i % 2 + 1}"}
        | {"speaker_name": "가나"[i % 2], "text": "말" * chars}
        for i in range(1, count + 1)
    ]


@pytest.mark.parametrize(
    ("lengths", "sizes"),
    [
        ([1_000] * 20, [20]),  # 40분까지는 그대로
        ([1_000] * 21, [10, 11]),
        ([1_000] * 50, [12, 13, 12, 13]),
        ([100] * 3 + [30_000] + [100] * 3, [3, 4]),  # 한 발화가 아주 길어도 발화는 쪼개지 않는다
        ([90_000], [1]),
        ([], [0]),
    ],
)
def test_a_meeting_is_split_between_utterances_into_similar_parts(lengths, sizes):
    rows = [{"id": i, "text": "말" * n} for i, n in enumerate(lengths)]
    parts = long_meeting.split(rows)
    assert [len(part) for part in parts] == sizes
    assert [row for part in parts for row in part] == rows


def test_a_part_is_never_split_again():
    for total in range(20_001, 120_000, 977):
        rows = [{"id": i, "text": "말" * (i * 37 % 900)} for i in range(total // 450)]
        assert all(len(long_meeting.split(part)) == 1 for part in long_meeting.split(rows))


def _ask(monkeypatch, answers):
    """물을 때마다 다음 답을 준다."""
    seen, left = [], list(answers)

    def handler(url, kw):
        seen.append(kw["json"])
        return _ok(json.dumps(left.pop(0), ensure_ascii=False))

    _mount(monkeypatch, handler)
    return seen


def _part(word, last):
    return {
        "topics": [f"{word} 일정", "예산"],
        "segments": [{"start_index": 1, "end_index": last, "title": word, "bullets": ["정함"]}],
        "overview": f"{word}입니다.",
        "speakers": [{"speaker": "가", "points": [f"{word} {n}" for n in range(1, 5)]}],
        "open_issues": [f"{word} 쟁점 {n}" for n in range(1, 6)],
        "tags": ["업무", "개인"] if word == "앞" else ["업무"],
    }


def test_a_long_meeting_is_summarised_in_parts_and_joined(monkeypatch):
    monkeypatch.setattr("localscribe_worker.llm_answer._MIN_INTERVAL_SECONDS", 0)
    seen, marks = _ask(monkeypatch, [_part("앞", 15), _part("뒤", 15)]), []
    out = SummaryClient("http://x", None, 5.0).summarize(
        model=QWEN,
        utterances=_meeting(30),
        output_language="ko",
        tag_candidates=["개인", "업무"],
        on_progress=marks.append,
    )
    # 부분마다 번호를 1부터 다시 매기고, 답의 번호는 원래 발화로 되돌린다
    asked = [request["messages"][1]["content"] for request in seen]
    assert [re.search(r"indexes are 1\.\.(\d+)", text)[1] for text in asked] == ["15", "15"]
    assert [(s.start_utterance_id, s.end_utterance_id, s.title) for s in out.segments] == [
        ("utt_1", "utt_15", "앞"),
        ("utt_16", "utt_30", "뒤"),
    ]
    assert out.overview == "앞입니다. 뒤입니다."
    assert out.topics == ["앞 일정", "예산", "뒤 일정"]
    # 개수가 정해진 것은 앞부분만 남지 않게 번갈아 고른다
    assert [s.points for s in out.speaker_points] == [["앞 1", "앞 2", "뒤 1", "뒤 2"]]
    assert out.open_issues == ["앞 쟁점 1", "앞 쟁점 2", "앞 쟁점 3", "뒤 쟁점 1", "뒤 쟁점 2"]
    assert out.suggested_tags == ["업무", "개인"]
    assert marks == sorted(marks)
    assert marks[-1] >= 50


def test_the_same_words_from_two_parts_are_kept_once():
    parts = [SummaryResponse(topics=["예산", "일정"]), SummaryResponse(topics=["예산", "채용"])]
    assert long_meeting.join(parts).topics == ["예산", "일정", "채용"]


def test_the_items_of_a_long_meeting_point_at_their_own_utterances(monkeypatch):
    item = {"kind": "action", "text": "보내기", "assignee_speaker_id": "spk_1", "primary_index": 2}
    seen = _ask(monkeypatch, [{"items": [item]}, {"items": [item]}])
    found = LensClient("http://x", None, 5.0, 8192).extract(
        model=QWEN, utterances=_meeting(30), output_language="ko"
    )
    assert len(seen) == 2
    assert [c.primary_utterance_id for c in found] == ["utt_2", "utt_17"]


def test_turbo_reads_the_whole_meeting_at_once(monkeypatch):
    seen = []

    def handler(url, kw):
        seen.append(kw["json"])
        said = "Speaker 가\n- 제안함\n\nSpeaker 나\n- 찬성함"
        return _ok("Segment 1-30\nTitle 일정\n- 정함\n\nOverview\n정했습니다.\n\n" + said)

    _mount(monkeypatch, handler)
    client = SummaryClient("http://x", None, 5.0)
    client.summarize(model=TURBO, utterances=_meeting(30), output_language="ko")
    assert len(seen) == 1
