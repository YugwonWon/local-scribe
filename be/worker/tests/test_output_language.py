import json
from contextlib import contextmanager

import httpx
import pytest

from localscribe_worker.lens_client import LensClient
from localscribe_worker.output_language import output_language_instruction
from localscribe_worker.summary_client import SummaryClient

# 이 설정이 생기기 전의 프롬프트 끝 문장. transcript일 때 한 글자도 달라지면 안 된다
#.
OLD_LENS_TAIL = "Write text in the language of the transcript."

# 이 설정이 생기기 전(커밋 600de2e)의 시스템 프롬프트 전체 — 그대로 옮겨 왔다:
#   git show 600de2e:be/worker/localscribe_worker/lens_client.py     (_EXTRACTION_SYSTEM_PROMPT)
# transcript일 때 지금 프롬프트가 이것과 바이트 단위로 같아야 한다
# (global-constraints).
#
# 렌즈 프롬프트는 그 뒤 결정·할 일·약속의 정의와 confidence를 일부러 넣었다(mtg_25 오탐,
# 2026-10). LocalScribe는 지나가며 한 약속과 다음 회의 날짜를 넣고, 마감일을 달력에서 찾게 했다
# (Qwen3.5-4B로 같은 회의: 10건 가운데 연도 두 개가 틀림 → 11건, 연도 모두 맞음).
# 아래는 그 판의 전문이고, 이 테스트가 지키는 것은 여전히 "transcript일 때 언어 지시가 본문을
# 바꾸지 않는다"는 성질이다.
OLD_EXTRACTION_SYSTEM_PROMPT = (
    "You are given a meeting transcript. The Speakers section lists one speaker per "
    "line as `<speaker_id> <name>`. After it, each transcript line is one utterance, "
    "formatted as `<index> <speaker name>: <text>`, in chronological order. "
    "Return a JSON object with only an items array. Each item must be an action, "
    "decision, or promise and have exactly these fields: kind, text, "
    "assignee_speaker_id (nullable), due_at (nullable), primary_index, "
    "supporting_indexes, confidence. "
    "An action is a task someone is asked to do or agrees to do. It also counts when someone "
    "answers in passing that they will finish, send, write, prepare or check something. "
    "A decision is a choice the participants settle on about what they will do next, such as "
    "adopting a plan, picking an option, or fixing a date, including the date of the next "
    "meeting; it must change what "
    "happens after the conversation. A promise is a commitment one speaker makes "
    "to another. Opinions, impressions, claims about the world, general "
    "observations, questions (including rhetorical ones), hypotheticals, jokes, "
    "and quotations are none of these, however firmly they are worded. "
    "Recordings that are not working meetings, such as talk shows, lectures, "
    "interviews, podcasts, or casual chats, usually contain none; return an empty "
    "items array for them unless a participant explicitly commits to something. "
    "confidence is high, medium, or low: how sure you are that the item really is "
    "the stated kind. "
    "Choose the exact primary utterance. primary_index and "
    "every supporting index must be index values from the transcript, and "
    "assignee_speaker_id must be a speaker_id from the Speakers section (not a "
    "name) or null. Write due_at as a YYYY-MM-DD calendar date. When an utterance "
    'states a relative deadline ("today", "next Thursday"), look it up in the '
    "Meeting date, This week and Next week lines; if it cannot be resolved, "
    "use null. Do not "
    "speculate or return duplicates. Write text in the language of the transcript."
)


def test_instruction_per_language():
    assert output_language_instruction("text", "transcript") == OLD_LENS_TAIL
    assert output_language_instruction("text", "ko") == (
        "Write text in Korean, even if the transcript is in another language."
    )
    assert output_language_instruction("text", "en") == (
        "Write text in English, even if the transcript is in another language."
    )


def _capture(monkeypatch, body):
    captured = {}

    def post(self, url, **kw):
        captured.update(kw)
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": json.dumps(body)}}]},
            request=httpx.Request("POST", url),
        )

    @contextmanager
    def stream(self, method, url, **kw):  # 요약은 스트림으로 받는다
        captured.update(kw)
        choice = {"delta": {"content": json.dumps(body)}, "finish_reason": "stop"}
        yield httpx.Response(200, text=f"data: {json.dumps({'choices': [choice]})}\n\n")

    monkeypatch.setattr(httpx.Client, "post", post)
    monkeypatch.setattr(httpx.Client, "stream", stream)
    return captured


UTTS = [{"id": "utt_1", "text": "가"}]


def _summary_prompt(monkeypatch, lang):
    captured = _capture(monkeypatch, {"topics": [], "segments": []})
    SummaryClient("http://x", None, 5.0, 8192).summarize(
        model="m", utterances=UTTS, output_language=lang
    )
    return captured["json"]["messages"][0]["content"]


def test_summary_language_changes_only_the_language_sentence(monkeypatch):
    bodies = set()
    for lang in ("transcript", "ko", "en"):
        instruction = output_language_instruction("every text", lang)
        body, found, style = _summary_prompt(monkeypatch, lang).partition(instruction)
        assert found
        # 한국어 회의록 말투는 한국어로 나올 수 있을 때만 붙는다
        assert bool(style) == (lang != "en")
        bodies.add(body)
    assert len(bodies) == 1


@pytest.mark.parametrize(
    ("lang", "tail"),
    [
        ("transcript", OLD_LENS_TAIL),
        ("ko", "Write text in Korean, even if the transcript is in another language."),
    ],
)
def test_lens_prompt_ends_with_the_instruction(monkeypatch, lang, tail):
    captured = _capture(monkeypatch, {"items": []})
    LensClient("http://x", None, 5.0, 8192).extract(
        model="m", utterances=UTTS, output_language=lang
    )
    system = captured["json"]["messages"][0]["content"]
    assert system.endswith(tail)


def test_lens_prompt_is_byte_identical_to_the_pre_change_prompt_for_transcript(monkeypatch):
    captured = _capture(monkeypatch, {"items": []})
    LensClient("http://x", None, 5.0, 8192).extract(
        model="m", utterances=UTTS, output_language="transcript"
    )
    system = captured["json"]["messages"][0]["content"]
    assert system == OLD_EXTRACTION_SYSTEM_PROMPT


def test_output_language_is_required(monkeypatch):
    _capture(monkeypatch, {"items": []})
    with pytest.raises(TypeError):
        SummaryClient("http://x", None, 5.0, 8192).summarize(  # type: ignore[call-arg]
            model="m", utterances=UTTS
        )
