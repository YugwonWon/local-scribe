"""요약을 줄 형식으로 받는 길 (`summary_text.py`와 그것을 쓰는 `summary_client.py`)."""

import json

import pytest

from localscribe_worker import summary_text
from localscribe_worker.errors import ErrorKind, WorkerError
from localscribe_worker.summary_client import SummaryClient
from tests.test_summary_client import _mount, _ok

TURBO = "turbo-fieldfare/gemma-4-26b-a4b-it"
ANSWER = """Topics
- 출시 일정
- 예산

Segment 1-2
Title 출시 일정 확정
- 출시일을 1월 20일로 정함
- 성능 시험은 500명 기준임

Segment 3-3
Title 예산
- 홍보 예산은 300만 원임

Overview
출시 일정과 예산을 정했습니다.
출시일은 1월 20일입니다.

Speaker 가
- 20일 출시를 제안함

Speaker 나
- 예산을 보고함

Open issues
- 홍보 시작일

Tags
- 업무
"""
MEETING = [
    {"id": "utt_1", "diar_label": "S0", "speaker_name": "가", "text": "출시는 20일로 하죠"},
    {"id": "utt_2", "diar_label": "S1", "speaker_name": "나", "text": "500명으로 시험할게요"},
    {"id": "utt_3", "diar_label": "S1", "speaker_name": "나", "text": "예산은 300만 원입니다"},
]


def test_every_block_is_read():
    assert summary_text.parse(ANSWER, 3) == {
        "topics": ["출시 일정", "예산"],
        "segments": [
            {
                "start_index": 1,
                "end_index": 2,
                "title": "출시 일정 확정",
                "bullets": ["출시일을 1월 20일로 정함", "성능 시험은 500명 기준임"],
            },
            {
                "start_index": 3,
                "end_index": 3,
                "title": "예산",
                "bullets": ["홍보 예산은 300만 원임"],
            },
        ],
        "overview": "출시 일정과 예산을 정했습니다. 출시일은 1월 20일입니다.",
        "speakers": [
            {"speaker": "가", "points": ["20일 출시를 제안함"]},
            {"speaker": "나", "points": ["예산을 보고함"]},
        ],
        "open_issues": ["홍보 시작일"],
        "tags": ["업무"],
    }


def test_decorated_labels_and_empty_blocks_are_read():
    out = summary_text.parse(
        "```\n**Topics**\n* 일정\n\n## Segment 4\n**Title**: 한 발화\n• 금요일임\n\n"
        "**Speaker 가:**\n- 말함\n\nOpen issues\n- None\n\nTags\n(none)\n```",
        4,
    )
    assert out["topics"] == ["일정"]
    segment = {"start_index": 4, "end_index": 4, "title": "한 발화", "bullets": ["금요일임"]}
    assert out["segments"] == [segment]
    assert out["speakers"] == [{"speaker": "가", "points": ["말함"]}]
    assert (out["open_issues"], out["tags"]) == ([], [])


@pytest.mark.parametrize(
    ("head", "title"),
    [("Segment 1-2 일정", "일정"), ("Segment 1-2\nTitle", "금요일임"), ("Segment 1-2", "금요일임")],
)
def test_a_title_is_found_wherever_it_was_written(head, title):
    # 이름표를 빼먹고 번호 옆에 적기도 하고, 아예 안 적기도 한다
    assert summary_text.parse(f"{head}\n- 금요일임", 2)["segments"][0]["title"] == title


def test_a_label_word_inside_a_bullet_stays_a_bullet():
    out = summary_text.parse("Segment 1-2 표기\n- Tags 칸을 없애기로 함\n- Speaker 표기를 바꿈", 2)
    assert out["segments"][0]["bullets"] == ["Tags 칸을 없애기로 함", "Speaker 표기를 바꿈"]


def test_a_sentence_that_starts_like_a_label_stays_a_sentence():
    out = summary_text.parse(
        "Segment 1-2 Plan\n- Moved\n\nOverview\nTopics were settled quickly.\n"
        "Speaker rules came last.\n\nOpen issues\n- Date",
        2,
    )
    assert out["overview"] == "Topics were settled quickly. Speaker rules came last."
    assert (out["topics"], out["speakers"], out["open_issues"]) == ([], [], ["Date"])


def test_an_answer_on_the_label_line_is_read():
    out = summary_text.parse("Segment 1 일정\n- 정함\n\n**Overview:** 정했습니다.\n\nTags: 업무", 1)
    assert (out["overview"], out["tags"]) == ("정했습니다.", ["업무"])


def test_a_broken_label_does_not_mix_two_people():
    # 실제로 나온 답: SPEAKER를 쓰다가 한국어가 끼어들고, 같은 사람을 두 번 적었다
    out = summary_text.parse(
        "Segment 1-2 일정\n- 정함\n\nSeg먼트 3-4\nTitle 예산\n- 300만 원임\n\n"
        "Overview\n정했습니다.\n\nSpeaker 가\n- 제안함\n\nSPE커 나\n- 보고함\n\n"
        "Open 이슈\n- 시작일",
        4,
    )
    assert [(s["start_index"], s["title"]) for s in out["segments"]] == [(1, "일정"), (3, "예산")]
    assert out["speakers"] == [
        {"speaker": "가", "points": ["제안함"]},
        {"speaker": "나", "points": ["보고함"]},
    ]
    assert out["open_issues"] == ["시작일"]


def test_a_speaker_without_the_label_is_read():
    # 실제로 나온 답: 앞의 몇 명에게만 "Speaker"를 붙였다
    out = summary_text.parse(
        "Segment 1-2 일정\n- 정함\n\nOverview\n정했습니다.\n\nSpeaker 화자_003\n- 제안함\n\n"
        "Speaker_001\n- 확정함\n\n화자_011\n- 보고함\n\nOpen issues\n- 시작일",
        2,
    )
    assert [(s["speaker"], s["points"]) for s in out["speakers"]] == [
        ("화자_003", ["제안함"]),
        ("Speaker_001", ["확정함"]),
        ("화자_011", ["보고함"]),
    ]
    assert out["open_issues"] == ["시작일"]


def test_a_long_meeting_asks_for_more_segments_and_for_its_end(monkeypatch):
    def asked(count):
        rows = [{**MEETING[0], "id": f"utt_{i}", "text": "말" * 100} for i in range(1, count + 1)]
        _, seen, run = _summarize(monkeypatch, ANSWER, utterances=rows)
        run()
        return seen[0]["messages"][1]["content"]

    assert asked(370).endswith(
        "Valid utterance indexes are 1..370.\n"
        "Write at least 11 Segment blocks. The first one starts at 1, each one starts "
        "right after the one before it ends, and the last one ends at 370."
    )
    # 짧은 회의는 모델이 알아서 나눈다. 적은 수를 말하면 거기에 맞춰 뭉뚱그린다.
    assert asked(40).endswith("Valid utterance indexes are 1..40.")
    # 몇 마디뿐이면 전체 요약을 3~5문장으로 늘려 쓰느라 없던 말을 붙인다.
    assert asked(1).endswith("add nothing that was not said.")


def _ranges(*written, last):
    text = "\n\n".join(f"Segment {r}\nTitle 제목 {i}\n- 내용" for i, r in enumerate(written))
    segments = summary_text.parse(text, last)["segments"]
    assert [s["title"] for s in segments] == [f"제목 {i}" for i in range(len(written))]
    return [(s["start_index"], s["end_index"]) for s in segments]


@pytest.mark.parametrize(
    ("written", "ranges"),
    [
        (("1-134", "135-243", "와 244-371"), [(1, 134), (135, 243), (244, 371)]),  # 실제로 나온 답
        # 실제로 나온 답: 앞 번호만 다른 낱말이 됐다. 남은 숫자는 끝 번호다
        (("1-134", "135-243", "써내려감-371"), [(1, 134), (135, 243), (244, 371)]),
        (("1-134", "써내려감-243", "244-371"), [(1, 134), (135, 243), (244, 371)]),
        (("1-134", "가나", "244-371"), [(1, 134), (135, 243), (244, 371)]),
        (("1-134", "135-243", "가나"), [(1, 134), (135, 243), (244, 371)]),
        (("1-134", "135", "244-371"), [(1, 134), (135, 243), (244, 371)]),
        # 숫자 하나를 잘못 썼다: 끝이 다음 단락을 삼키거나, 처음이 뒤나 앞으로 튄다
        (("1-134", "135-343", "244-307"), [(1, 134), (135, 243), (244, 307)]),
        (("1-134", "135-24", "244-371"), [(1, 134), (135, 243), (244, 371)]),
        (("1-134", "335-243", "244-371"), [(1, 134), (135, 243), (244, 371)]),
        (("1-134", "135-243", "24-371"), [(1, 134), (135, 243), (244, 371)]),
        (("1-134", "135-243", "244-3711"), [(1, 134), (135, 243), (244, 371)]),
        # 말없이 건너뛴 곳은 그대로 둔다
        (("1-10", "15-20", "31-40"), [(1, 10), (15, 20), (31, 40)]),
        # 발화가 몇 개 없는 회의에서 같은 발화를 두 번 쓴 것은 뒤에서 합친다
        (("1-1", "1-1", "2-371"), [(1, 1), (1, 1), (2, 371)]),
    ],
)
def test_a_wrong_number_is_read_from_its_neighbours(written, ranges):
    assert _ranges(*written, last=371) == ranges


def test_a_segment_without_room_joins_the_one_before():
    out = summary_text.parse(
        "Segment 1-34\nTitle 업무 점검\n- 배포함.\n\n"
        "Segment 수빈-수빈\nTitle 첫 화면\n- 시안이 늦어짐.\n\n"  # 실제로 나온 답
        "Segment 35-61\nTitle 요금제\n- 3단계로 줄임.",
        61,
    )
    assert [(s["start_index"], s["end_index"], s["title"]) for s in out["segments"]] == [
        (1, 34, "업무 점검"),
        (35, 61, "요금제"),
    ]
    assert out["segments"][0]["bullets"] == ["배포함.", "시안이 늦어짐."]


@pytest.mark.parametrize("label", ["전체 요약\n", "Over뷰\n", ""])
def test_the_overview_is_found_without_its_label(label):
    out = summary_text.parse(
        f"Segment 1-2\nTitle 일정\n- 정함\n\n{label}일정을 정했습니다.\n금요일입니다.\n\n"
        "Speaker 가\n- 제안함",
        2,
    )
    assert out["overview"] == "일정을 정했습니다. 금요일입니다."
    assert out["segments"][0]["bullets"] == ["정함"]


def test_a_paragraph_inside_a_segment_stays_there():
    out = summary_text.parse(
        "Segment 1-2\nTitle 일정\n- 정함\n\n금요일까지 정리함.\n\nOverview\n정했습니다.", 2
    )
    assert out["segments"][0]["bullets"] == ["정함", "금요일까지 정리함."]
    assert out["overview"] == "정했습니다."


def test_the_position_moves_forward_through_the_answer():
    steps = [
        summary_text.written(ANSWER[:n], utterances=3, voices=2) for n in range(0, len(ANSWER), 7)
    ]
    assert steps == sorted(steps)
    assert steps[0] < 0.05 and steps[-1] > 0.9


def _summarize(monkeypatch, content, model=TURBO, **kwargs):
    seen = []

    def handler(url, kw):
        seen.append(kw["json"] if "json" in kw else json.loads(kw["content"]))
        return _ok(content)

    _mount(monkeypatch, handler)
    client = SummaryClient("http://x", None, 5.0, 8192)
    return (
        client,
        seen,
        lambda: client.summarize(
            model=model, output_language="ko", **{"utterances": MEETING, **kwargs}
        ),
    )


def test_turbo_is_asked_for_text_and_its_answer_becomes_a_summary(monkeypatch):
    client, seen, run = _summarize(monkeypatch, ANSWER, tag_candidates=["업무", "개인"])
    out = run()
    assert "response_format" not in seen[0]
    system = seen[0]["messages"][0]["content"]
    assert "Segment <first index>-<last index>\nTitle <title>" in system
    assert "JSON" not in system
    assert out.segments[0].end_utterance_id == "utt_2"
    assert [s.diar_label for s in out.speaker_points] == ["S0", "S1"]
    assert (out.open_issues, out.suggested_tags) == (["홍보 시작일"], ["업무"])


def test_blocks_that_were_not_wanted_are_not_asked_for():
    alone = summary_text.layout(with_speakers=False, with_tags=False)
    rules = summary_text.rules(with_speakers=False, with_tags=False)
    assert "Speaker" not in alone + rules
    assert "Tags" not in alone + rules


@pytest.mark.parametrize(
    ("answer", "titles", "overview"),
    [
        ("Segment 1-2\nTitle 인사\n\nOverview\n짧은 인사입니다.", ["인사"], "짧은 인사입니다."),
        ("Overview\n마이크를 시험한 녹음입니다.", [], "마이크를 시험한 녹음입니다."),
        ("Segment 1-2\n\nOverview\n짧은 인사입니다.", [], "짧은 인사입니다."),
    ],
)
def test_a_meeting_of_a_few_words_still_gets_a_summary(monkeypatch, answer, titles, overview):
    _, _, run = _summarize(monkeypatch, answer)
    out = run()
    assert ([s.title for s in out.segments], out.overview) == (titles, overview)


def test_a_text_without_segments_is_an_error(monkeypatch):
    client, _, run = _summarize(monkeypatch, "회의 내용을 요약할 수 없습니다.")
    with pytest.raises(WorkerError) as raised:
        run()
    assert raised.value.kind is ErrorKind.PERMANENT
    assert client.conversation is None


def test_the_finished_talk_is_kept_word_for_word(monkeypatch):
    # 할 일 찾기가 이 대화에 이어서 묻는다. 답이 한 글자라도 다르면 서버가 전사를 다시 읽는다.
    client, seen, run = _summarize(monkeypatch, ANSWER)
    run()
    talk = client.conversation
    assert talk.model == TURBO
    assert talk.messages == [*seen[0]["messages"], {"role": "assistant", "content": ANSWER}]
    assert talk.transcript in seen[0]["messages"][1]["content"]


def test_a_misspelt_speaker_is_found_by_the_part_that_is_right(monkeypatch):
    # "화자_007"을 "화로_007"로 쓴 답이 실제로 나왔다
    people = {"화자_006": "S6", "화자_007": "S7", "이도윤": "S1", "박서연": "S2"}
    meeting = [
        {"id": f"utt_{i}", "diar_label": voice, "speaker_name": name, "text": "말함"}
        for i, (name, voice) in enumerate(people.items(), 1)
    ]
    named = ["화로_007", "이도윤 팀장", "박서현", "화자_009"]
    answer = "Segment 1-4\nTitle 일정\n- 정함\n\n" + "\n\n".join(
        f"Speaker {name}\n- {name}의 말" for name in named
    )
    out = _summarize(monkeypatch, answer, utterances=meeting)[2]()
    # 비슷한 다른 이름(박서현)과 없는 번호(009)는 누구인지 알 수 없어 버린다
    assert [(p.diar_label, p.points) for p in out.speaker_points] == [
        ("S7", ["화로_007의 말"]),
        ("S1", ["이도윤 팀장의 말"]),
    ]


# 발화 여덟 개, 하나에 200자. 단락에서 500자 넘게 빠지면 다시 묻는다.
LONG = [
    {"id": f"utt_{i}", "diar_label": "S0", "speaker_name": "가", "text": "말" * 200}
    for i in range(1, 9)
]


def _segment(first, last, title):
    return f"Segment {first}-{last}\nTitle {title}\n- {title} 이야기를 함\n"


def _asked(monkeypatch, answers, **kwargs):
    """물을 때마다 다음 답을 준다. 숫자는 HTTP 오류다."""
    seen, left = [], list(answers)

    def handler(url, kw):
        seen.append(kw["json"])
        answer = left.pop(0)
        if isinstance(answer, int):
            return _ok("{}", status=answer)
        return _ok(answer[0], **answer[1])

    _mount(monkeypatch, handler)
    client = SummaryClient("http://x", None, 5.0, 8192)
    return client, seen, client.summarize(model=TURBO, output_language="ko", **kwargs)


def _in_turn(monkeypatch, *answers, **kwargs):
    client, seen, out = _asked(monkeypatch, answers, utterances=LONG, **kwargs)
    return (
        client,
        seen,
        [
            (int(s.start_utterance_id[4:]), int(s.end_utterance_id[4:]), s.title)
            for s in out.segments
        ],
    )


def _answer(*segments, finish_reason="stop"):
    return "\n".join(_segment(*s) for s in segments), {"finish_reason": finish_reason}


def test_a_stretch_the_summary_skipped_is_asked_for_in_the_same_talk(monkeypatch):
    first = _answer((1, 2, "시작"), (7, 8, "끝"))
    second = _answer((3, 4, "예산"), (5, 6, "일정"))
    client, seen, segments = _in_turn(monkeypatch, first, second)
    assert segments == [(1, 2, "시작"), (3, 4, "예산"), (5, 6, "일정"), (7, 8, "끝")]
    assert seen[1]["messages"][:-1] == [
        *seen[0]["messages"],
        {"role": "assistant", "content": first[0]},
    ]
    assert "leave out utterances 3-6." in seen[1]["messages"][-1]["content"]
    # 할 일 찾기는 늘어난 대화에 이어서 묻는다
    assert client.conversation.messages == [
        *seen[1]["messages"],
        {"role": "assistant", "content": second[0]},
    ]


def test_a_short_stretch_may_be_left_out(monkeypatch):
    _, seen, segments = _in_turn(monkeypatch, _answer((1, 3, "시작"), (6, 8, "끝")))
    assert len(seen) == 1
    assert len(segments) == 2


def test_segments_written_out_of_order_leave_nothing_out(monkeypatch):
    _, seen, _ = _in_turn(monkeypatch, _answer((1, 2, "시작"), (6, 8, "끝"), (3, 5, "예산")))
    assert len(seen) == 1


def test_what_is_still_missing_is_asked_for_once_more_and_no_further(monkeypatch):
    first, second, third = _answer((8, 8, "끝")), _answer((1, 2, "시작")), _answer((3, 3, "예산"))
    _, seen, segments = _in_turn(monkeypatch, first, second, third)
    asked = [request["messages"][-1]["content"].partition(".")[0] for request in seen[1:]]
    assert [question.rpartition(" ")[2] for question in asked] == ["1-7", "3-7"]
    assert segments == [(1, 2, "시작"), (3, 3, "예산"), (8, 8, "끝")]


def test_a_segment_outside_the_missing_stretch_is_cut_or_ignored(monkeypatch):
    first = _answer((1, 2, "시작"), (7, 8, "끝"))
    second = _answer((1, 2, "시작"), (3, 8, "예산"))
    _, _, segments = _in_turn(monkeypatch, first, second)
    assert segments == [(1, 2, "시작"), (3, 6, "예산"), (7, 8, "끝")]


@pytest.mark.parametrize("answer", [500, 400, ("모르겠습니다.", {})])
def test_the_summary_is_kept_when_the_missing_part_does_not_come(monkeypatch, answer):
    first = _answer((1, 2, "시작"), (7, 8, "끝"))
    _, seen, segments = _in_turn(monkeypatch, first, answer)
    assert len(seen) == 2
    assert segments == [(1, 2, "시작"), (7, 8, "끝")]


def test_a_missing_part_that_was_cut_off_keeps_its_whole_lines(monkeypatch):
    first = _answer((1, 2, "시작"), (7, 8, "끝"))
    cut = ("Segment 3-6\nTitle 예산\n- 예산을 정함\n- 홍보비는 300", {"finish_reason": "length"})
    client, _, segments = _in_turn(monkeypatch, first, cut)
    assert segments[1] == (3, 6, "예산")
    assert client.conversation.messages[-1]["content"] == cut[0]


def test_the_progress_never_goes_back_when_more_is_asked_for(monkeypatch):
    monkeypatch.setattr("localscribe_worker.llm_answer._MIN_INTERVAL_SECONDS", 0)
    marks = []
    first = _answer((1, 2, "시작"), (7, 8, "끝"))
    second = _answer((3, 4, "예산"), (5, 6, "일정"))
    _in_turn(monkeypatch, first, second, on_progress=marks.append)
    assert marks == sorted(marks)
    assert marks[0] < 90 <= marks[-1] <= 99


# 세 사람이 200자씩 번갈아 네 번, 한 사람은 한 번만 말한다.
FIRST_MEETING = [
    {"id": f"utt_{i + 1}", "diar_label": f"S{who}", "speaker_name": f"화자_00{who}"}
    | {"text": "말" * 200}
    for i, who in enumerate([1, 2, 3] * 4 + [4])
]


def _said(*people, segment="Segment 1-13\nTitle 일정\n- 일정을 정함\n\n"):
    blocks = [f"Speaker {name}\n- {point}" for name, point in people]
    return segment + "\n\n".join(blocks), {}


def _opinions(out):
    return [(p.diar_label, p.points) for p in out.speaker_points]


def test_people_lumped_together_are_asked_for_by_name(monkeypatch):
    first = _said(("화자_001", "진행함"), ("화자_모두", "함께 검토함"))
    second = _said(("화자_002", "예산을 냄"), ("화자_003", "반대함"), segment="")
    client, seen, out = _asked(monkeypatch, [first, second], utterances=FIRST_MEETING)
    # 한 번만 말한 화자_004는 묻지 않는다
    assert "no Speaker block for 화자_002, 화자_003." in seen[1]["messages"][-1]["content"]
    assert _opinions(out) == [("S1", ["진행함"]), ("S2", ["예산을 냄"]), ("S3", ["반대함"])]
    assert [s.title for s in out.segments] == ["일정"]
    assert client.conversation.messages == [
        *seen[1]["messages"],
        {"role": "assistant", "content": second[0]},
    ]


def test_people_are_asked_for_after_the_missing_segments(monkeypatch):
    monkeypatch.setattr("localscribe_worker.llm_answer._MIN_INTERVAL_SECONDS", 0)
    marks = []
    first = _said(("화자_001", "진행함"), segment="Segment 1-9\nTitle 일정\n- 정함\n\n")
    second = _answer((10, 13, "예산"))
    third = _said(("화자_002", "예산을 냄"), ("화자_003", "반대함"), segment="")
    _, seen, out = _asked(
        monkeypatch, [first, second, third], utterances=FIRST_MEETING, on_progress=marks.append
    )
    assert len(seen) == 3
    assert [s.title for s in out.segments] == ["일정", "예산"]
    assert [voice for voice, _ in _opinions(out)] == ["S1", "S2", "S3"]
    assert marks == sorted(marks)


def test_nobody_is_asked_for_when_everyone_who_spoke_is_there(monkeypatch):
    everyone = [(f"화자_00{n}", "말함") for n in (1, 2, 3)]
    _, seen, _ = _asked(monkeypatch, [_said(*everyone)], utterances=FIRST_MEETING)
    assert len(seen) == 1


@pytest.mark.parametrize("answer", [500, ("모르겠습니다.", {})])
def test_the_first_opinions_are_kept_when_the_others_do_not_come(monkeypatch, answer):
    first = _said(("화자_001", "진행함"))
    _, seen, out = _asked(monkeypatch, [first, answer], utterances=FIRST_MEETING)
    assert len(seen) == 2
    assert _opinions(out) == [("S1", ["진행함"])]
