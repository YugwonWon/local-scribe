import dataclasses
import json
from datetime import date

import httpx
import pytest

from localscribe_worker.errors import LLM_REQUEST_FAILED, ErrorKind, WorkerError
from localscribe_worker.lens_client import LensClient, _due_date, _written
from localscribe_worker.llm_answer import Conversation
from localscribe_worker.summary_client import _render_transcript


def test_client_posts_openai_chat_completion_with_bearer(httpx_mock):
    client = LensClient("http://localhost:11434/v1", "secret", 12.0, 8192)
    httpx_mock.add_response(json={"choices": [{"message": {"content": '{"items": []}'}}]})

    assert client.extract(output_language="transcript", model="job-model", utterances=[]) == []

    request = httpx_mock.get_request()
    assert request.url == "http://localhost:11434/v1/chat/completions"
    assert request.headers["Authorization"] == "Bearer secret"
    body = json.loads(request.content)
    assert body["model"] == "job-model"
    assert body["response_format"] == {"type": "json_object"}


def test_client_caps_generation_with_max_tokens(httpx_mock):
    # 서버 기본 상한(mlx_lm.server는 512)에 걸리면 JSON이 중간에서 잘려
    # llm_invalid_response로 실패한다 — 상한을 요청 바디에서 명시한다.
    httpx_mock.add_response(json={"choices": [{"message": {"content": '{"items": []}'}}]})

    LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model", utterances=[]
    )

    assert json.loads(httpx_mock.get_request().content)["max_tokens"] == 8192


def test_client_sends_no_auth_header_without_api_key(httpx_mock):
    httpx_mock.add_response(json={"choices": [{"message": {"content": '{"items": []}'}}]})

    LensClient("http://localhost:11434/v1/", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model", utterances=[]
    )

    assert "Authorization" not in httpx_mock.get_request().headers


@pytest.mark.parametrize("status_code", [408, 429, 500])
def test_client_maps_retryable_http_status_to_transient_error(httpx_mock, status_code):
    httpx_mock.add_response(status_code=status_code, text="unavailable")

    with pytest.raises(WorkerError) as raised:
        LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
            output_language="transcript", model="job-model", utterances=[]
        )

    assert raised.value.kind is ErrorKind.TRANSIENT


def test_client_maps_invalid_llm_json_to_permanent_error(httpx_mock):
    httpx_mock.add_response(json={"choices": [{"message": {"content": "not json"}}]})

    with pytest.raises(WorkerError) as raised:
        LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
            output_language="transcript", model="job-model", utterances=[]
        )

    assert raised.value.kind is ErrorKind.PERMANENT


def test_client_maps_transport_errors_to_transient_error(httpx_mock):
    httpx_mock.add_exception(httpx.ConnectError("connection refused"))

    with pytest.raises(WorkerError) as raised:
        LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
            output_language="transcript", model="job-model", utterances=[]
        )

    assert raised.value.kind is ErrorKind.TRANSIENT


def test_client_sends_the_lens_extraction_contract_prompt_and_utterances(httpx_mock):
    httpx_mock.add_response(json={"choices": [{"message": {"content": '{"items": []}'}}]})
    utterances = [
        {
            "id": "utt_1",
            "speaker_id": "spk_1",
            "speaker_name": "Ada",
            "text": "I will send it Friday.",
            "start_ms": 0,
            "end_ms": 1000,
        }
    ]

    LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model", utterances=utterances
    )

    body = json.loads(httpx_mock.get_request().content)
    assert body["messages"] == [
        {
            "role": "system",
            "content": (
                "You are given a meeting transcript. The Speakers section lists one speaker per "
                "line as `<speaker_id> <name>`. After it, each transcript line is one utterance, "
                "formatted as `<index> <speaker name>: <text>`, in chronological order. "
                "Return a JSON object with only an items array. Each item must be an action, "
                "decision, or promise and have exactly these fields: kind, text, "
                "assignee_speaker_id (nullable), due_at (nullable), primary_index, "
                "supporting_indexes, confidence. "
                "An action is a task someone is asked to do or agrees to do. It also counts "
                "when someone answers in passing that they will finish, send, write, prepare "
                "or check something. "
                "A decision is a "
                "choice the participants settle on about what they will do next, such as "
                "adopting a plan, picking an option, or fixing a date, including the date of "
                "the next meeting; it must change what "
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
            ),
        },
        # 진짜 spk id는 Speakers 명단에 한 번씩 — assignee_speaker_id가 SpeakerId
        # 패턴을 요구해서, 본문에서 뺀 id를 모델이 지목할 곳이 있어야 한다.
        # utterance는 인덱스로만 — 진짜 utt id를 실으면 모델이 숫자 보간으로
        # 프롬프트에 없는 id를 지어낸다 (mtg_1의 utt_2658)
        {
            "role": "user",
            "content": (
                "Speakers:\nspk_1 Ada\n\n1 Ada: I will send it Friday."
                "\n\nValid utterance indexes are 1..1."
            ),
        },
    ]


def test_client_prompt_omits_ids_and_timestamps_the_model_cannot_use(httpx_mock):
    httpx_mock.add_response(json={"choices": [{"message": {"content": '{"items": []}'}}]})
    utterances = [
        {
            "id": "utt_1",
            "speaker_id": "spk_1",
            "speaker_name": "Ada",
            "text": "다음 주까지\n정리할게요",
            "start_ms": 1234567,
            "end_ms": 1234890,
        },
        # speaker_name이 없으면 speaker_id가 화자 자리를 대신한다
        {"id": "utt_2", "speaker_id": "spk_2", "speaker_name": None, "text": "네", "start_ms": 0},
    ]

    LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model", utterances=utterances
    )

    sent = json.loads(httpx_mock.get_request().content)["messages"][1]["content"]
    roster, transcript = sent.split("\n\n", 1)
    # 이름 없는 화자는 명단에 id만 실리고 본문에서도 id가 화자 자리를 대신한다
    assert roster.splitlines() == ["Speakers:", "spk_1 Ada", "spk_2"]
    # 발화 내부 개행은 접는다 — 한 utterance는 한 줄
    assert transcript.splitlines()[:2] == ["1 Ada: 다음 주까지 정리할게요", "2 spk_2: 네"]
    assert "1234567" not in sent and "start_ms" not in sent
    # spk id는 명단에만 — 본문에 발화마다 반복되지 않는다
    assert "spk_1" not in transcript


def test_client_lists_each_speaker_once_in_order_of_first_appearance(httpx_mock):
    httpx_mock.add_response(json={"choices": [{"message": {"content": '{"items": []}'}}]})
    utterances = [
        {"id": "utt_1", "speaker_id": "spk_2", "speaker_name": "Bo", "text": "가"},
        {"id": "utt_2", "speaker_id": "spk_1", "speaker_name": "Ada", "text": "나"},
        {"id": "utt_3", "speaker_id": "spk_2", "speaker_name": "Bo", "text": "다"},
        {"id": "utt_4", "speaker_id": None, "speaker_name": None, "text": "라"},
    ]

    LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model", utterances=utterances
    )

    sent = json.loads(httpx_mock.get_request().content)["messages"][1]["content"]
    roster = sent.split("\n\n", 1)[0]
    assert roster.splitlines() == ["Speakers:", "spk_2 Bo", "spk_1 Ada"]


def test_client_omits_the_speakers_section_when_no_utterance_has_a_speaker(httpx_mock):
    httpx_mock.add_response(json={"choices": [{"message": {"content": '{"items": []}'}}]})

    LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model", utterances=[{"id": "utt_1", "text": "가"}]
    )

    sent = json.loads(httpx_mock.get_request().content)["messages"][1]["content"]
    assert sent == "1: 가\n\nValid utterance indexes are 1..1."


def test_client_treats_a_timeout_as_permanent(httpx_mock):
    # 같은 프롬프트를 다시 던지면 같은 자리에서 같은 시간을 쓰고 죽는다
    httpx_mock.add_exception(httpx.TimeoutException("timed out"))
    with pytest.raises(WorkerError) as exc:
        LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
            output_language="transcript", model="job-model", utterances=[]
        )
    assert exc.value.kind is ErrorKind.PERMANENT
    assert exc.value.code == LLM_REQUEST_FAILED


def test_client_treats_a_connection_error_as_transient(httpx_mock):
    # 연결 실패는 다르다 — 서버가 아직 안 떴거나 재기동 중일 수 있다
    httpx_mock.add_exception(httpx.ConnectError("connection refused"))
    with pytest.raises(WorkerError) as exc:
        LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
            output_language="transcript", model="job-model", utterances=[]
        )
    assert exc.value.kind is ErrorKind.TRANSIENT


def test_client_names_the_budget_when_the_reply_is_truncated(httpx_mock):
    # 잘린 items 배열은 "Invalid JSON"으로 보여서 모델 포맷 버그로 오진된다
    httpx_mock.add_response(
        json={
            "choices": [
                {"message": {"content": '{"items": [{"kind": "act'}, "finish_reason": "length"}
            ]
        }
    )
    with pytest.raises(WorkerError) as exc:
        LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
            output_language="transcript", model="job-model", utterances=[]
        )
    assert exc.value.kind is ErrorKind.PERMANENT
    assert "max_tokens" in exc.value.message


@pytest.mark.parametrize(
    "content",
    [
        '```json\n{"items": []}\n```',
        '```\n{"items": []}\n```',
        '  ```json\n{"items": []}\n```  ',
    ],
)
def test_client_parses_a_response_wrapped_in_a_markdown_code_fence(httpx_mock, content):
    httpx_mock.add_response(json={"choices": [{"message": {"content": content}}]})

    assert (
        LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
            output_language="transcript", model="job-model", utterances=[]
        )
        == []
    )


def test_client_disables_model_reasoning(httpx_mock):
    httpx_mock.add_response(json={"choices": [{"message": {"content": '{"items": []}'}}]})

    LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model", utterances=[]
    )

    assert json.loads(httpx_mock.get_request().content)["reasoning_effort"] == "none"


def test_client_sends_non_ascii_utterance_text_unescaped(httpx_mock):
    httpx_mock.add_response(json={"choices": [{"message": {"content": '{"items": []}'}}]})
    utterances = [
        {
            "id": "utt_1",
            "speaker_id": "spk_1",
            "speaker_name": "박서연",
            "text": "내일까지 보고서 보내겠습니다",
            "start_ms": 0,
            "end_ms": 1000,
        }
    ]

    LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model", utterances=utterances
    )

    user_message = json.loads(httpx_mock.get_request().content)["messages"][1]["content"]
    assert "내일까지 보고서 보내겠습니다" in user_message
    assert "\\u" not in user_message


def test_client_accepts_a_bare_items_array(httpx_mock):
    content = json.dumps(
        [
            {
                "kind": "action",
                "text": "send the report",
                "assignee_speaker_id": "spk_1",
                "due_at": None,
                "primary_index": 1,
                "supporting_indexes": [],
            }
        ]
    )
    httpx_mock.add_response(json={"choices": [{"message": {"content": content}}]})

    items = LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model", utterances=[{"id": "utt_1", "text": "가"}]
    )

    assert [item.primary_utterance_id for item in items] == ["utt_1"]


def test_client_maps_indexes_back_to_real_utterance_ids(httpx_mock):
    # 모델은 인덱스만 알고, 저장 계약(LensCandidate)은 진짜 id를 든다
    content = json.dumps(
        {
            "items": [
                {
                    "kind": "promise",
                    "text": "내일까지 보고서",
                    "primary_index": 2,
                    "supporting_indexes": [1, 3],
                }
            ]
        }
    )
    httpx_mock.add_response(json={"choices": [{"message": {"content": content}}]})
    utterances = [
        {"id": "utt_7", "text": "가"},
        {"id": "utt_9", "text": "나"},
        {"id": "utt_12", "text": "다"},
    ]

    items = LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model", utterances=utterances
    )

    assert items[0].primary_utterance_id == "utt_9"
    assert items[0].supporting_utterance_ids == ["utt_7", "utt_12"]
    # nullable 생략 허용은 그대로다
    assert items[0].assignee_speaker_id is None and items[0].due_at is None


def test_client_drops_low_confidence_items_and_keeps_the_hint(httpx_mock):
    # mtg_25(토크쇼)의 "결정" 12건은 전부 의견·질문이었다 — 모델이 low라고 답한 항목은
    # 저장하지 않고, 모르는 표기는 그 항목만 확신도 없음으로 둔다
    content = json.dumps(
        {
            "items": [
                {"kind": "decision", "text": "말이 많으면 손해", "primary_index": 1,
                 "confidence": "low"},
                {"kind": "decision", "text": "베타는 5월", "primary_index": 2,
                 "confidence": "High"},
                {"kind": "action", "text": "자료 공유", "primary_index": 2,
                 "confidence": "sure"},
            ]
        }
    )
    httpx_mock.add_response(json={"choices": [{"message": {"content": content}}]})

    items = LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript",
        model="job-model",
        utterances=[{"id": "utt_1", "text": "가"}, {"id": "utt_2", "text": "나"}],
    )

    assert [(i.text, i.confidence) for i in items] == [("베타는 5월", "high"), ("자료 공유", None)]


def test_client_drops_the_item_whose_primary_index_is_out_of_range(httpx_mock):
    """근거로 쓸 수 없는 항목만 버리고 나머지는 살린다.

    렌즈 항목의 primary는 "이 발화가 근거다"라는 지목이라, 요약 구간처럼 범위 안으로
    접으면 안 된다 — 엉뚱한 발화에 주장을 붙이는 셈이고 UI의 근거 점프가 관계없는
    곳으로 간다. 그렇다고 run 전체를 죽이면 멀쩡한 항목까지 잃는다(mtg_1의 job_3에서
    날짜 6개가 항목 10건을 날린 것과 같은 all-or-nothing 문제). 그 항목만 버린다.
    """
    content = json.dumps(
        {
            "items": [
                {"kind": "action", "text": "버려질 것", "primary_index": 99},
                {"kind": "decision", "text": "살아남을 것", "primary_index": 1},
            ]
        }
    )
    httpx_mock.add_response(json={"choices": [{"message": {"content": content}}]})

    items = LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model", utterances=[{"id": "utt_1", "text": "가"}]
    )
    assert [item.text for item in items] == ["살아남을 것"]
    assert items[0].primary_utterance_id == "utt_1"


def test_client_drops_only_the_out_of_range_supporting_indexes(httpx_mock):
    """보조 근거는 선택 항목이다 — 하나가 범위 밖이라고 항목을 버리지 않는다."""
    content = json.dumps(
        {
            "items": [
                {
                    "kind": "promise",
                    "text": "내일까지 보고서",
                    "primary_index": 1,
                    "supporting_indexes": [2, 99, 0],
                }
            ]
        }
    )
    httpx_mock.add_response(json={"choices": [{"message": {"content": content}}]})

    items = LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model",
        utterances=[{"id": "utt_1", "text": "가"}, {"id": "utt_2", "text": "나"}],
    )
    assert items[0].primary_utterance_id == "utt_1"
    assert items[0].supporting_utterance_ids == ["utt_2"]


def test_client_returns_no_items_when_every_index_is_out_of_range(httpx_mock):
    """전부 버려져도 실패가 아니다 — 0건 추출은 정상 결과다(렌즈 섹션이 사라진다)."""
    content = json.dumps({"items": [{"kind": "action", "text": "t", "primary_index": 99}]})
    httpx_mock.add_response(json={"choices": [{"message": {"content": content}}]})

    assert (
        LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
            output_language="transcript",
            model="job-model",
            utterances=[{"id": "utt_1", "text": "가"}],
        )
        == []
    )


def test_client_prompt_states_the_index_range(httpx_mock):
    """고를 수 있는 인덱스를 못 박는다 — 요약 쪽(mtg_16)에서 없는 인덱스를 지목한 것과
    같은 실패를 애초에 줄인다."""
    httpx_mock.add_response(json={"choices": [{"message": {"content": '{"items": []}'}}]})

    LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model",
        utterances=[{"id": "utt_1", "text": "가"}, {"id": "utt_2", "text": "나"}],
    )
    sent = json.loads(httpx_mock.get_requests()[0].content)["messages"][1]["content"]
    assert "1..2" in sent


def test_client_drops_an_unparseable_due_at_but_keeps_the_item(httpx_mock):
    # 모델은 "오늘"·"22 일" 같은 상대 표현을 그대로 낸다. 예전에는 pydantic 검증이
    # all-or-nothing이라 날짜 하나가 추출 run 전체를 llm_invalid_response로 죽였다
    # (mtg_1의 job_3: 날짜 6개가 항목 10건을 날렸다).
    httpx_mock.add_response(
        json={
            "choices": [
                {
                    "message": {
                        "content": json.dumps(
                            {
                                "items": [
                                    {
                                        "kind": "action",
                                        "text": "보고서 보내기",
                                        "due_at": "오늘",
                                        "primary_index": 1,
                                        "supporting_indexes": [],
                                    },
                                    {
                                        "kind": "action",
                                        "text": "회의록 정리",
                                        "due_at": "2026-09-22",
                                        "primary_index": 1,
                                        "supporting_indexes": [],
                                    },
                                    {
                                        "kind": "action",
                                        "text": "자정 마감",
                                        "due_at": "2026-09-22T00:00:00",
                                        "primary_index": 1,
                                        "supporting_indexes": [],
                                    },
                                    {
                                        "kind": "action",
                                        "text": "UTC 타임스탬프",
                                        "due_at": "2026-09-22T10:00:00Z",
                                        "primary_index": 1,
                                        "supporting_indexes": [],
                                    },
                                ]
                            }
                        )
                    }
                }
            ]
        }
    )

    items = LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript",
        model="job-model",
        utterances=[{"id": "utt_1", "text": "오늘까지 보내주세요."}],
    )

    # 모델은 날짜 대신 ISO datetime을 내는 일이 잦다 — date.fromisoformat이
    # 거부해도 datetime.fromisoformat으로 한 번 더 받아야 파싱 가능한 값을
    # 버리지 않는다.
    assert [i.due_at for i in items] == [
        None,
        date(2026, 9, 22),
        date(2026, 9, 22),
        date(2026, 9, 22),
    ]
    assert [i.text for i in items] == [
        "보고서 보내기",
        "회의록 정리",
        "자정 마감",
        "UTC 타임스탬프",
    ]


def test_client_puts_the_meeting_date_and_two_weeks_at_the_top_of_the_prompt(httpx_mock):
    httpx_mock.add_response(json={"choices": [{"message": {"content": '{"items": []}'}}]})
    utterances = [
        {"id": "utt_1", "speaker_id": "spk_1", "speaker_name": "Ada", "text": "오늘까지 보낼게요."}
    ]

    LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript",
        model="job-model",
        utterances=utterances,
        meeting_date=date(2026, 9, 2),
    )

    user = json.loads(httpx_mock.get_request().content)["messages"][1]["content"]
    assert user == (
        "Meeting date: Wed 2026-09-02\n"
        "This week: Mon 2026-08-31, Tue 2026-09-01, Wed 2026-09-02, Thu 2026-09-03, "
        "Fri 2026-09-04, Sat 2026-09-05, Sun 2026-09-06\n"
        "Next week: Mon 2026-09-07, Tue 2026-09-08, Wed 2026-09-09, Thu 2026-09-10, "
        "Fri 2026-09-11, Sat 2026-09-12, Sun 2026-09-13"
        "\n\nSpeakers:\nspk_1 Ada\n\n1 Ada: 오늘까지 보낼게요."
        "\n\nValid utterance indexes are 1..1."
    )


def test_client_omits_the_meeting_date_line_when_it_is_unknown(httpx_mock):
    httpx_mock.add_response(json={"choices": [{"message": {"content": '{"items": []}'}}]})

    LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model", utterances=[{"id": "utt_1", "text": "hi"}]
    )

    user = json.loads(httpx_mock.get_request().content)["messages"][1]["content"]
    assert "Meeting date" not in user


def _extract(httpx_mock, items, utterances):
    httpx_mock.add_response(
        json={"choices": [{"message": {"content": json.dumps({"items": items})}}]}
    )
    return LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="job-model", utterances=utterances
    )


def test_client_drops_only_the_item_with_an_unknown_kind(httpx_mock):
    """모델이 "없다"를 `{"kind": "none"}` 항목으로 냈다(Qwen3.5-4B × 토론 녹음).

    kind Literal이 응답 전체를 거절하면 멀쩡한 항목까지 run째 PERMANENT로 죽는다.
    그 항목만 버린다 — 범위 밖 primary_index와 같은 처리다.
    """
    items = _extract(
        httpx_mock,
        [
            {"kind": "none", "text": "결정이나 할 일이 없다", "primary_index": 1},
            {"kind": "decision", "text": "살아남을 것", "primary_index": 1},
        ],
        [{"id": "utt_1", "text": "가"}],
    )
    assert [(item.kind, item.text) for item in items] == [("decision", "살아남을 것")]


def test_client_drops_items_whose_kind_is_null_or_missing(httpx_mock):
    items = _extract(
        httpx_mock,
        [
            {"kind": None, "text": "null", "primary_index": 1},
            {"text": "빠짐", "primary_index": 1},
            {"kind": "action", "text": "살아남을 것", "primary_index": 1},
        ],
        [{"id": "utt_1", "text": "가"}],
    )
    assert [item.text for item in items] == ["살아남을 것"]


def test_client_accepts_a_kind_in_another_case(httpx_mock):
    items = _extract(
        httpx_mock,
        [{"kind": " Action ", "text": "할 일", "primary_index": 1}],
        [{"id": "utt_1", "text": "가"}],
    )
    assert [item.kind for item in items] == ["action"]


_ROSTER_UTTERANCES = [
    {"id": "utt_1", "text": "가", "speaker_id": "spk_14", "speaker_name": "Speaker_098"},
    {"id": "utt_2", "text": "나", "speaker_id": "spk_3", "speaker_name": "김"},
]


@pytest.mark.parametrize(
    "assignee",
    [
        "spk_098",  # 이름 Speaker_098에서 지어낸 id — 형식부터 틀리다(Gemma 4)
        "spk_98",  # 형식은 맞지만 명단에 없다 — 예전엔 persist가 run째 죽였다
        "Speaker_098",  # id 대신 이름
        42,
    ],
)
def test_client_clears_an_assignee_that_is_not_in_the_speaker_roster(httpx_mock, assignee):
    """담당자가 틀린 항목은 담당자 없음으로 두고 항목은 살린다(due_at과 같은 관대화)."""
    items = _extract(
        httpx_mock,
        [
            {
                "kind": "action",
                "text": "할 일",
                "primary_index": 1,
                "assignee_speaker_id": assignee,
            }
        ],
        _ROSTER_UTTERANCES,
    )
    assert [(item.text, item.assignee_speaker_id) for item in items] == [("할 일", None)]


@pytest.mark.parametrize("assignee", ["spk_14", "spk_s14", "SPK14"])
def test_client_keeps_an_assignee_from_the_speaker_roster(httpx_mock, assignee):
    # Gemma 4가 "spk_2"를 "spk_s2"로 쓴 적이 있다. 번호가 그대로면 그 사람이다.
    items = _extract(
        httpx_mock,
        [
            {
                "kind": "promise",
                "text": "약속",
                "primary_index": 2,
                "assignee_speaker_id": assignee,
            }
        ],
        _ROSTER_UTTERANCES,
    )
    assert [item.assignee_speaker_id for item in items] == ["spk_14"]


def test_client_drops_a_bare_unknown_kind_item_without_other_fields(httpx_mock):
    """`{"kind": "none"}`만 있고 text·primary_index가 없어도 그 항목만 버린다.

    다른 필드 검증보다 먼저 걸러야 한다 — 아니면 text 누락이 응답 전체를 다시 거절한다.
    """
    items = _extract(
        httpx_mock,
        [{"kind": "none"}, {"kind": "action", "text": "살아남을 것", "primary_index": 1}],
        [{"id": "utt_1", "text": "가"}],
    )
    assert [item.text for item in items] == ["살아남을 것"]


def test_client_reads_a_streamed_answer_and_reports_progress(httpx_mock):
    # 읽는 데만 몇 분이 걸리는 회의도 신호가 오는 동안은 끊기지 않고, 어디까지 왔는지 알 수 있다.
    chunk = {"choices": [{"delta": {"content": '{"items": []}'}, "finish_reason": "stop"}]}
    httpx_mock.add_response(
        content=f": keepalive 500/1000\n\ndata: {json.dumps(chunk)}\n\ndata: [DONE]\n\n".encode(),
        headers={"Content-Type": "text/event-stream"},
    )
    heard = []
    items = LensClient("http://localhost:11434/v1", None, 12.0, 8192).extract(
        output_language="transcript", model="m", utterances=[], on_progress=heard.append
    )
    assert items == []
    assert json.loads(httpx_mock.get_request().content)["stream"] is True
    # 읽는 몫은 1000 / (1000 + 5 × 500) = 28%, 그 절반
    assert heard == [14]


def test_the_position_of_an_answer_is_the_last_line_it_points_to():
    assert _written('{"items": [', 50) == 0
    assert _written('{"items": [{"primary_index": 10}, {"primary_index": 25', 50) == 0.5
    assert _written('{"items": [{"primary_index": 99}', 50) == 1


def test_a_due_date_follows_the_words_of_its_utterance(httpx_mock):
    # Qwen3.5 4B는 달력을 받고도 요일을 하루씩 틀린다 (spoken_date)
    said = ["이번 주 금요일까지 할게요", "다음 주 금요일에 만나요", "오늘 중으로 할게요"]
    rows = [{"id": f"utt_{i}", "text": text} for i, text in enumerate(said, 1)]
    given = ["2026-12-31", None, "2026-12-29"]
    items = [
        {"kind": "action", "text": "할 일", "due_at": due, "primary_index": i}
        for i, due in enumerate(given, 1)
    ]
    answer = json.dumps({"items": items})
    httpx_mock.add_response(json={"choices": [{"message": {"content": answer}}]})
    found = LensClient("http://x/v1", None, 12.0, 8192).extract(
        model="qwen", utterances=rows, meeting_date=date(2026, 12, 29), output_language="ko"
    )
    assert [i.due_at for i in found] == [date(2027, 1, 1), None, date(2026, 12, 29)]


# ── turbo-fieldfare: 한 건을 한 줄로 받고, 요약을 끝낸 대화에 이어서 묻는다 ─────────────

TURBO = "turbo-fieldfare/gemma-4-26b-a4b-it"
MEETING = [
    {"id": "utt_1", "speaker_id": "spk_1", "speaker_name": "가", "text": "출시는 20일로 하죠"},
    {"id": "utt_2", "speaker_id": "spk_2", "speaker_name": "나", "text": "보고서는 제가 쓸게요"},
]


def _ask(httpx_mock, content, **kwargs):
    httpx_mock.add_response(json={"choices": [{"message": {"content": content}}]})
    items = LensClient("http://x/v1", None, 12.0, 8192).extract(
        **{"output_language": "ko", "model": TURBO, "utterances": MEETING, **kwargs}
    )
    return items, json.loads(httpx_mock.get_request().content)


def test_turbo_answers_one_line_per_item(httpx_mock):
    answer = (
        "# 1-1\n"
        "1 | decision | - | 01-20 | 출시일을 1월 20일로 정함\n\n"
        "# 2-2\n"
        "- `2 | promise | spk_2 | - | 보고서 작성 (초안 | 최종)`\n"
    )
    items, body = _ask(httpx_mock, answer, meeting_date=date(2026, 12, 29))
    assert "response_format" not in body
    decision, task = items
    assert (decision.kind, decision.primary_utterance_id) == ("decision", "utt_1")
    assert (decision.assignee_speaker_id, decision.due_at) == (None, date(2027, 1, 20))
    assert (task.kind, task.assignee_speaker_id, task.due_at) == ("action", "spk_2", None)
    assert task.text == "보고서 작성 (초안 | 최종)"


@pytest.mark.parametrize(
    "answer", ["NONE", "# 1-1\nNONE\n\n# 2-2\nNONE.", "와 1-1\nNONE\n\n# 2-2\nNONE"]
)
def test_turbo_says_none_when_there_is_nothing(httpx_mock, answer):
    assert _ask(httpx_mock, answer)[0] == []


def test_a_part_without_items_is_not_an_odd_line(httpx_mock, caplog):
    items, _ = _ask(httpx_mock, "# 1-1\nNONE\n\n# 2-2\n2 | action | spk_2 | - | 보고서 작성")
    assert [i.text for i in items] == ["보고서 작성"]
    assert "dropped" not in caplog.text


def test_a_cut_off_answer_keeps_the_lines_before_the_cut(httpx_mock):
    row = "2 | action | spk_2 | - | 보고서 작성\n"
    answer = f"# 1-2\n{row}{row}1 | decision | - | - | 출시"
    httpx_mock.add_response(
        json={"choices": [{"message": {"content": answer}, "finish_reason": "length"}]}
    )
    items = LensClient("http://x/v1", None, 12.0, 8192).extract(
        output_language="ko", model=TURBO, utterances=MEETING
    )
    assert [i.text for i in items] == ["보고서 작성"]


def test_one_odd_line_does_not_cost_the_others(httpx_mock, caplog):
    items, _ = _ask(httpx_mock, "할 일 목록입니다.\n2 | action | spk_2 | - | 보고서 작성")
    assert [i.text for i in items] == ["보고서 작성"]
    assert "1 lens line(s) dropped" in caplog.text


def test_a_line_that_leaves_out_an_empty_cell_still_counts(httpx_mock, caplog):
    answer = (
        "1 | decision | - | 출시일을 정함\n"
        "1 | decision | 가격을 정함\n"
        "2 | promise | spk_2 | 보고서 작성\n"
        "2 | action | this Fri | 초안 작성"
    )
    items, _ = _ask(httpx_mock, answer, meeting_date=date(2026, 12, 29))
    assert [(i.text, i.assignee_speaker_id, i.due_at) for i in items] == [
        ("출시일을 정함", None, None),
        ("가격을 정함", None, None),
        ("보고서 작성", "spk_2", None),
        ("초안 작성", None, date(2027, 1, 1)),
    ]
    assert "lens" not in caplog.text


def test_an_item_said_again_at_the_end_is_kept_once(httpx_mock):
    row = "action | spk_2 | 01-12 | 초안 작성"
    items, _ = _ask(
        httpx_mock,
        f"1 | {row}\n2 | {row}\n2 | action | spk_2 | 01-13 | 초안 작성",
        meeting_date=date(2026, 12, 29),
    )
    assert [(i.primary_utterance_id, i.due_at) for i in items] == [
        ("utt_1", date(2027, 1, 12)),
        ("utt_2", date(2027, 1, 13)),
    ]


def test_turbo_follows_only_a_deadline_that_was_said_clearly(httpx_mock):
    # "이번 주 목요일까지"를 금요일로 적거나 빠뜨렸다. 다른 날짜는 모델이 고른 것을 둔다.
    said = ["계약은 이번 주 목요일까지 할게요", "업체는 1월 말까지면 돼요", "15일부터 의무로 하죠"]
    rows = [{"id": f"utt_{i}", "text": text} for i, text in enumerate(said, 1)]
    answer = (
        "1 | action | - | this Fri | 장소 계약\n"
        "2 | action | - | - | 업체 조사\n"
        "3 | action | - | 01-08 | 설치 문서 배포"
    )
    items, _ = _ask(httpx_mock, answer, meeting_date=date(2026, 12, 29), utterances=rows)
    assert [i.due_at for i in items] == [date(2026, 12, 31), date(2027, 1, 31), date(2027, 1, 8)]


def test_a_wrong_character_does_not_cost_the_item(httpx_mock):
    # 모델이 천 토큰에 한 번쯤 엉뚱한 글자를 쓴다 (summary_text)
    answer = (
        "와 1 | decision | - | 2027-01-20 | 출시일을 정함\n"
        "2번 | actoin | spk_2 | 2로-01-19 | 보고서 작성\n"
        "spk_1 | action | 2 | - | 칸을 바꿔 쓴 줄\n"
        "1 | none | - | - | 없음"
    )
    items, _ = _ask(httpx_mock, answer, meeting_date=date(2026, 12, 29))
    assert [(i.kind, i.primary_utterance_id, i.due_at) for i in items] == [
        ("decision", "utt_1", date(2027, 1, 20)),
        ("action", "utt_2", date(2027, 1, 19)),
    ]


@pytest.mark.parametrize(
    "answer", ["이 회의에는 할 일이 많습니다.", "# 1-2\naction | 보고서 작성\n\n# 3-4\nNONE"]
)
def test_an_answer_without_a_single_readable_line_is_an_error(httpx_mock, answer):
    with pytest.raises(WorkerError) as raised:
        _ask(httpx_mock, answer)
    assert raised.value.kind is ErrorKind.PERMANENT


@pytest.mark.parametrize(
    ("cell", "due"),
    [
        ("today", date(2026, 12, 29)),
        ("tomorrow", date(2026, 12, 30)),
        ("this Fri", date(2027, 1, 1)),
        ("next fri", date(2027, 1, 8)),
        ("next Monday", date(2027, 1, 4)),
        ("와 this Thu", date(2026, 12, 31)),
        ("01-15", date(2027, 1, 15)),
        ("12-31", date(2026, 12, 31)),
        ("12-22", date(2026, 12, 22)),  # 지난주까지였던 일
        ("07-01", date(2027, 7, 1)),
        ("1월 5일", date(2027, 1, 5)),
        ("2027-02-02", date(2027, 2, 2)),
        ("02-30", None),
        ("15th", date(2027, 1, 15)),
        ("31st", date(2026, 12, 31)),
        ("29일", date(2026, 12, 29)),
        ("30th", date(2026, 12, 30)),
        ("3rd", date(2027, 1, 3)),
        ("Thursday", date(2026, 12, 31)),
        ("Mon", date(2027, 1, 4)),
        ("last Thu", None),
        ("01-end", date(2027, 1, 31)),
        ("2월 말", date(2027, 2, 28)),
        ("13-end", None),
        ("next week", None),
        ("금요일", None),
        ("-", None),
    ],
)
def test_the_day_people_said_becomes_a_date(cell, due):
    assert _due_date(cell, date(2026, 12, 29)) == due  # 화요일


def test_without_the_meeting_date_there_is_no_due_date():
    assert _due_date("next Fri", None) is None


def _talk(**changes):
    first = {"role": "user", "content": _render_transcript(MEETING)}
    talk = Conversation(TURBO, first["content"], [first, {"role": "assistant", "content": "요약"}])
    return dataclasses.replace(talk, **changes)


def test_after_the_summary_the_transcript_is_not_sent_again(httpx_mock):
    talk = _talk()
    _, body = _ask(httpx_mock, "NONE", meeting_date=date(2026, 12, 29), after=talk)
    *before, question = body["messages"]
    assert before == talk.messages  # 글자 하나라도 다르면 서버가 처음부터 다시 읽는다
    assert question["role"] == "user"
    assert "2026-12-29" not in question["content"]  # 회의 날짜를 알면 날짜를 세려다 틀린다
    assert "spk_2 나" in question["content"]
    assert "보고서는 제가 쓸게요" not in question["content"]


@pytest.mark.parametrize("changes", [{"model": "other"}, {"transcript": "1 가: 이름을 고치기 전"}])
def test_a_talk_about_something_else_is_not_continued(httpx_mock, changes):
    _, body = _ask(httpx_mock, "NONE", after=_talk(**changes))
    assert [m["role"] for m in body["messages"]] == ["system", "user"]
    assert "보고서는 제가 쓸게요" in body["messages"][1]["content"]


def test_another_model_is_always_asked_from_the_start(httpx_mock):
    qwen = "mlx-community/Qwen3.5-4B-8bit"
    _, body = _ask(httpx_mock, '{"items": []}', model=qwen, after=_talk(model=qwen))
    assert [m["role"] for m in body["messages"]] == ["system", "user"]


def test_the_position_of_a_line_answer_is_the_last_line_it_points_to():
    assert _written("3 | decision | - | - | 가\n12 | action | - | - | 나", 48) == 0.25
    assert _written("# 1-23\nNONE\n\n# 24-", 48) == 0.5  # 할 일이 없는 부분도 지나온 자리다
