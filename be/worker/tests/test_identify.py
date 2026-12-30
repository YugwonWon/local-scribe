import pytest

from localscribe_worker.contracts import Participants
from localscribe_worker.models.base import DiarSegment
from localscribe_worker.pipeline.identify import (
    centroids_by_label,
    identify_clusters,
    identify_embedding,
)
from tests.conftest import seed_speaker, seed_voiceprint


def test_centroids_l2_normalized_mean():
    segs = [DiarSegment("S0", 0, 1), DiarSegment("S0", 1, 2), DiarSegment("S1", 2, 3)]
    embs = [[3.0, 0.0] + [0.0] * 190, [0.0, 4.0] + [0.0] * 190, [1.0, 0.0] + [0.0] * 190]
    c = centroids_by_label(segs, embs)
    assert set(c) == {"S0", "S1"}
    # S0 mean = (1.5, 2.0,...) → normalized magnitude 1
    import math

    assert abs(math.sqrt(sum(x * x for x in c["S0"])) - 1.0) < 1e-6


def test_centroids_weight_segments_by_duration():
    # A 9s segment and a 1s segment are not equal evidence. Weighting by duration
    # keeps sub-second crosstalk from dragging a centroid toward the corpus mean —
    # measured to drop the worst different-speaker pair in mtg_1 from .674 to .619.
    segs = [DiarSegment("S0", 0, 9000), DiarSegment("S0", 9000, 10000)]
    embs = [[1.0, 0.0] + [0.0] * 190, [0.0, 1.0] + [0.0] * 190]
    c = centroids_by_label(segs, embs)
    assert c["S0"][0] == pytest.approx(0.9939, abs=1e-3)  # 9:1, then normalized
    assert c["S0"][1] == pytest.approx(0.1104, abs=1e-3)


def test_centroids_equal_durations_match_plain_mean():
    segs = [DiarSegment("S0", 0, 1000), DiarSegment("S0", 1000, 2000)]
    embs = [[1.0, 0.0] + [0.0] * 190, [0.0, 1.0] + [0.0] * 190]
    c = centroids_by_label(segs, embs)
    assert c["S0"][0] == pytest.approx(0.7071, abs=1e-3)
    assert c["S0"][1] == pytest.approx(0.7071, abs=1e-3)


def test_centroids_zero_length_segment_does_not_divide_by_zero():
    segs = [DiarSegment("S0", 500, 500)]
    embs = [[1.0, 0.0] + [0.0] * 190]
    c = centroids_by_label(segs, embs)
    assert c["S0"] == [1.0, 0.0] + [0.0] * 190


def test_centroids_skip_none_embeddings():
    # None(너무 짧은 클립)은 평균을 희석하지 않는다
    segs = [DiarSegment("S0", 0, 1), DiarSegment("S0", 1, 2)]
    embs = [[1.0, 0.0] + [0.0] * 190, None]
    c = centroids_by_label(segs, embs)
    assert c["S0"] == [1.0, 0.0] + [0.0] * 190


def test_centroids_all_none_label_kept_with_none_centroid():
    # 전부 짧은 라벨도 dict에 남는다 (cluster row 보존 경로) — 값만 None
    segs = [DiarSegment("S0", 0, 1), DiarSegment("S1", 1, 2)]
    embs = [None, [1.0] + [0.0] * 191]
    c = centroids_by_label(segs, embs)
    assert set(c) == {"S0", "S1"}
    assert c["S0"] is None
    assert c["S1"] is not None


def test_identify_none_centroid_is_unidentified_without_db_query(conn):
    # threshold=0.0이면 어떤 voiceprint든 매칭되므로, None이 나오는 것 자체가
    # DB 조회를 타지 않았다는 증거다
    sid = seed_speaker(conn, enrollment_status="ready")
    seed_voiceprint(conn, speaker_id=sid, embedding=[1.0] + [0.0] * 191)
    out = identify_clusters(
        conn,
        {"S0": None},
        model="speechbrain/spkrec-ecapa-voxceleb",
        dimension=192,
        threshold=0.0,
    )
    assert out["S0"].speaker_id is None


def test_identify_matches_ready_speaker_above_threshold(conn):
    sid = seed_speaker(conn, enrollment_status="ready")
    seed_voiceprint(conn, speaker_id=sid, embedding=[1.0] + [0.0] * 191)
    centroids = {"S0": [1.0] + [0.0] * 191}  # identical direction → similarity 1.0
    out = identify_clusters(
        conn, centroids, model="speechbrain/spkrec-ecapa-voxceleb", dimension=192, threshold=0.7
    )
    assert out["S0"].speaker_id == sid


def test_identify_below_threshold_is_none(conn):
    sid = seed_speaker(conn, enrollment_status="ready")
    seed_voiceprint(conn, speaker_id=sid, embedding=[1.0] + [0.0] * 191)
    centroids = {"S0": [0.0, 1.0] + [0.0] * 190}  # orthogonal → similarity 0
    out = identify_clusters(
        conn, centroids, model="speechbrain/spkrec-ecapa-voxceleb", dimension=192, threshold=0.7
    )
    assert out["S0"].speaker_id is None


def test_identify_ignores_wrong_model(conn):
    pending = seed_speaker(conn, enrollment_status="pending")
    seed_voiceprint(conn, speaker_id=pending, embedding=[1.0] + [0.0] * 191)
    ready_other_model = seed_speaker(conn, enrollment_status="ready")
    seed_voiceprint(
        conn, speaker_id=ready_other_model, embedding=[1.0] + [0.0] * 191, model="other-model"
    )
    out = identify_clusters(
        conn,
        {"S0": [1.0] + [0.0] * 191},
        model="speechbrain/spkrec-ecapa-voxceleb",
        dimension=192,
        threshold=0.5,
    )
    assert out["S0"].speaker_id is None


def test_identify_matches_provisional_speaker(conn):
    # Auto-created speakers are the ONLY speakers a fresh install has, so excluding
    # them made cross-meeting identification structurally impossible — the same
    # audio uploaded twice produced two disjoint speaker sets.
    prov = seed_speaker(conn, enrollment_status="provisional")
    seed_voiceprint(conn, speaker_id=prov, embedding=[1.0] + [0.0] * 191)
    out = identify_clusters(
        conn,
        {"S0": [1.0] + [0.0] * 191},
        model="speechbrain/spkrec-ecapa-voxceleb",
        dimension=192,
        threshold=0.5,
    )
    assert out["S0"].speaker_id == prov


def test_identify_ignores_pending_and_failed_speakers(conn):
    # 'pending'/'failed' are enrollment jobs mid-flight or dead — their voiceprint
    # row may be absent or half-written. Only settled speakers are candidates.
    for status in ("pending", "failed"):
        sid = seed_speaker(conn, enrollment_status=status)
        seed_voiceprint(conn, speaker_id=sid, embedding=[1.0] + [0.0] * 191)
    out = identify_clusters(
        conn,
        {"S0": [1.0] + [0.0] * 191},
        model="speechbrain/spkrec-ecapa-voxceleb",
        dimension=192,
        threshold=0.5,
    )
    assert out["S0"].speaker_id is None
    assert out["S0"].suggested_speaker_id is None


def test_identify_suggests_within_band_without_linking(conn):
    # The band between suggest_threshold and threshold is where the score is too
    # close to call: record the candidate for the user, but do not bind it.
    sid = seed_speaker(conn, enrollment_status="provisional")
    seed_voiceprint(conn, speaker_id=sid, embedding=[1.0, 0.0] + [0.0] * 190)
    # cos(45°) ≈ 0.707 — inside [0.60, 0.80)
    centroid = [1.0, 1.0] + [0.0] * 190
    out = identify_clusters(
        conn,
        {"S0": centroid},
        model="speechbrain/spkrec-ecapa-voxceleb",
        dimension=192,
        threshold=0.8,
        suggest_threshold=0.6,
    )
    assert out["S0"].speaker_id is None
    assert out["S0"].suggested_speaker_id == sid
    assert out["S0"].similarity == pytest.approx(0.7071, abs=1e-3)


def test_identify_below_suggest_band_reports_nothing(conn):
    sid = seed_speaker(conn, enrollment_status="ready")
    seed_voiceprint(conn, speaker_id=sid, embedding=[1.0, 0.0] + [0.0] * 190)
    out = identify_clusters(
        conn,
        {"S0": [0.0, 1.0] + [0.0] * 190},  # orthogonal → 0.0
        model="speechbrain/spkrec-ecapa-voxceleb",
        dimension=192,
        threshold=0.8,
        suggest_threshold=0.6,
    )
    assert out["S0"].speaker_id is None
    assert out["S0"].suggested_speaker_id is None
    assert out["S0"].similarity is None


def test_identify_without_suggest_threshold_never_suggests(conn):
    # v1–v3 payloads carry no suggest_threshold; they must behave exactly as before.
    sid = seed_speaker(conn, enrollment_status="provisional")
    seed_voiceprint(conn, speaker_id=sid, embedding=[1.0, 0.0] + [0.0] * 190)
    out = identify_clusters(
        conn,
        {"S0": [1.0, 1.0] + [0.0] * 190},
        model="speechbrain/spkrec-ecapa-voxceleb",
        dimension=192,
        threshold=0.8,
    )
    assert out["S0"].speaker_id is None
    assert out["S0"].suggested_speaker_id is None


def test_identify_picks_best_candidate_not_merely_one_above_threshold(conn):
    near = seed_speaker(conn, enrollment_status="ready", name="near")
    seed_voiceprint(conn, speaker_id=near, embedding=[1.0, 0.05] + [0.0] * 190)
    far = seed_speaker(conn, enrollment_status="provisional", name="far")
    seed_voiceprint(conn, speaker_id=far, embedding=[1.0, 0.6] + [0.0] * 190)
    out = identify_clusters(
        conn,
        {"S0": [1.0, 0.0] + [0.0] * 190},
        model="speechbrain/spkrec-ecapa-voxceleb",
        dimension=192,
        threshold=0.7,
    )
    assert out["S0"].speaker_id == near


def test_identify_embedding_binds_at_threshold_and_returns_similarity(conn):
    sid = seed_speaker(conn, enrollment_status="ready")
    seed_voiceprint(conn, speaker_id=sid, embedding=[1.0] + [0.0] * 191)
    hit = identify_embedding(
        conn, [1.0] + [0.0] * 191, "speechbrain/spkrec-ecapa-voxceleb", 192, 0.6
    )
    assert hit is not None
    assert hit[0] == sid and hit[1] == pytest.approx(1.0, abs=1e-6)


def test_identify_embedding_returns_none_below_threshold_or_without_candidates(conn):
    assert identify_embedding(conn, [1.0] + [0.0] * 191, "m", 192, 0.6) is None
    sid = seed_speaker(conn, enrollment_status="ready")
    seed_voiceprint(conn, speaker_id=sid, embedding=[1.0] + [0.0] * 191)
    far = [0.0, 1.0] + [0.0] * 190  # cosine 0
    assert identify_embedding(conn, far, "speechbrain/spkrec-ecapa-voxceleb", 192, 0.6) is None
    # 모델이 다르면 후보가 아니다
    assert identify_embedding(conn, [1.0] + [0.0] * 191, "other-model", 192, 0.6) is None


def test_every_match_sets_at_most_one_id_and_similarity_iff_an_id(conn):
    sid = seed_speaker(conn, enrollment_status="ready")
    seed_voiceprint(conn, speaker_id=sid, embedding=[1.0, 0.0] + [0.0] * 190)
    out = identify_clusters(
        conn,
        {
            "bind": [1.0, 0.0] + [0.0] * 190,  # 1.0
            "suggest": [1.0, 1.0] + [0.0] * 190,  # ≈0.707
            "below": [1.0, 3.0] + [0.0] * 190,  # ≈0.316
            "none": None,
        },
        model="speechbrain/spkrec-ecapa-voxceleb",
        dimension=192,
        threshold=0.8,
        suggest_threshold=0.6,
    )
    assert out["bind"].speaker_id == sid
    assert out["suggest"].suggested_speaker_id == sid
    for label, m in out.items():
        assert not (m.speaker_id and m.suggested_speaker_id), label
        has_id = m.speaker_id is not None or m.suggested_speaker_id is not None
        assert (m.similarity is not None) == has_id, label


# --- RC5: 재처리로 구버전 utterance에만 남은 provisional 화자는 후보가 아니다 ---
# 실제 경로(persist 두 번)로 상태를 만든다: 재처리는 meeting_cluster를 지우고(성문의
# source_cluster_id → NULL) 구버전 utterance는 렌즈 근거로 남긴다(마이그레이션 013).

_M = "speechbrain/spkrec-ecapa-voxceleb"
_A = [1.0, 0.0] + [0.0] * 190
_B = [0.0, 1.0] + [0.0] * 190  # _A와 직교


def _utt(label):
    return {
        "speaker_id": None,
        "diar_label": label,
        "start_ms": 0,
        "end_ms": 1,
        "text": "x",
        "confidence": None,
        "status": "ok",
        "transcript_error": None,
        "order_index": 0,
    }


def _persist_version(conn, mid, pv, label, centroid, resolved=None):
    from localscribe_worker import db
    from tests.conftest import seed_job

    jid = seed_job(conn, meeting_id=mid)
    conn.execute(
        "UPDATE meeting SET processing_version=%s, current_job_id=%s, status='processing' "
        "WHERE id=%s",
        (pv, jid, mid),
    )
    conn.execute(
        "UPDATE job SET status='running', locked_by='w1', locked_at=now(), attempts=1 WHERE id=%s",
        (jid,),
    )
    out = db.persist_process_meeting(
        conn,
        job_id=jid,
        worker_id="w1",
        meeting_id=mid,
        processing_version=pv,
        normalized_key="k",
        duration_ms=1,
        utterances=[_utt(label)],
        clusters=[{"diar_label": label, "centroid": centroid, "resolved_speaker_id": resolved}],
        embedding_model=_M,
        embedding_dim=192,
    )
    assert out == "committed"


def _first_provisional(conn):
    return conn.execute("SELECT id FROM speaker ORDER BY created_at, id LIMIT 1").fetchone()["id"]


def test_identify_skips_provisional_kept_only_by_prior_version_utterances(conn):
    from tests.conftest import seed_meeting

    mid = seed_meeting(conn, status="processing")
    _persist_version(conn, mid, 0, "S0", _A)
    stale = _first_provisional(conn)
    _persist_version(conn, mid, 1, "S0", _B)  # 새 버전은 다른 화자로 갈렸다
    out = identify_clusters(conn, {"S0": _A}, model=_M, dimension=192, threshold=0.5)
    assert out["S0"].speaker_id != stale
    assert out["S0"].speaker_id is None


def test_identify_keeps_provisional_rebound_by_current_version(conn):
    # 재처리가 같은 화자에 다시 결합하면 성문의 source_cluster_id는 NULL이 되지만
    # 화자는 현행 버전이 참조한다 — 여전히 후보다.
    from tests.conftest import seed_meeting

    mid = seed_meeting(conn, status="processing")
    _persist_version(conn, mid, 0, "S0", _A)
    prov = _first_provisional(conn)
    _persist_version(conn, mid, 1, "S0", _A, resolved=prov)
    orphan = conn.execute(
        "SELECT source_cluster_id FROM voiceprint WHERE speaker_id=%s", (prov,)
    ).fetchone()
    assert orphan["source_cluster_id"] is None
    out = identify_clusters(conn, {"S0": _A}, model=_M, dimension=192, threshold=0.5)
    assert out["S0"].speaker_id == prov


def test_identify_keeps_ready_speaker_whose_auto_cluster_voiceprint_lost_its_cluster(conn):
    # resolve·이름 확정으로 ready가 된 화자의 성문은 source='auto_cluster'인 채 남는다.
    # 재처리로 구버전에만 남아도 사용자가 확정한 화자이므로 후보에서 빠지면 안 된다.
    from tests.conftest import seed_meeting

    mid = seed_meeting(conn, status="processing")
    _persist_version(conn, mid, 0, "S0", _A)
    sid = _first_provisional(conn)
    conn.execute("UPDATE speaker SET enrollment_status='ready' WHERE id=%s", (sid,))
    _persist_version(conn, mid, 1, "S1", _B)
    out = identify_clusters(conn, {"S0": _A}, model=_M, dimension=192, threshold=0.5)
    assert out["S0"].speaker_id == sid


# --- 참석자를 고른 회의 — 후보를 고른 사람으로 좁히고 자동 연결 문턱을 낮춘다 ---


def _at(similarity, axis=1):
    """첫 축과의 코사인이 `similarity`인 단위 벡터. 나머지는 `axis` 축에 싣는다."""
    v = [0.0] * 192
    v[0] = similarity
    v[axis] = (1 - similarity**2) ** 0.5
    return v


def _person(conn, name, embedding, status="ready"):
    sid = seed_speaker(conn, name=name, enrollment_status=status)
    seed_voiceprint(conn, speaker_id=sid, embedding=embedding)
    return sid


def _chosen(conn, centroids, *speaker_ids):
    return identify_clusters(
        conn,
        centroids,
        model=_M,
        dimension=192,
        threshold=0.8,
        suggest_threshold=0.6,
        participants=Participants(speaker_ids=list(speaker_ids), threshold=0.72),
    )


def test_a_chosen_participant_binds_at_a_score_that_is_only_a_suggestion_otherwise(conn):
    kim = _person(conn, "김", _A)
    open_set = identify_clusters(
        conn, {"S0": _at(0.75)}, model=_M, dimension=192, threshold=0.8, suggest_threshold=0.6
    )
    assert open_set["S0"].speaker_id is None
    assert open_set["S0"].suggested_speaker_id == kim
    chosen = _chosen(conn, {"S0": _at(0.75)}, kim)
    assert chosen["S0"].speaker_id == kim
    assert chosen["S0"].similarity == pytest.approx(0.75, abs=1e-3)


def test_a_chosen_participant_below_its_threshold_is_still_only_a_suggestion(conn):
    kim = _person(conn, "김", _A)
    out = _chosen(conn, {"S0": _at(0.65), "S1": _at(0.3)}, kim)
    assert (out["S0"].speaker_id, out["S0"].suggested_speaker_id) == (None, kim)
    assert (out["S1"].speaker_id, out["S1"].suggested_speaker_id) == (None, None)


def test_someone_left_off_the_list_is_suggested_instead_of_naming_the_neighbour(conn):
    kim = _person(conn, "김", _A)
    lee = _person(conn, "이", _at(0.75))
    out = _chosen(conn, {"S0": _at(0.75)}, kim)
    assert out["S0"].speaker_id is None
    assert out["S0"].suggested_speaker_id == lee


def test_an_unnamed_speaker_from_an_earlier_meeting_does_not_block_the_participant(conn):
    kim = _person(conn, "김", _A)
    _person(conn, "화자_005", _at(0.75), status="provisional")
    assert _chosen(conn, {"S0": _at(0.75)}, kim)["S0"].speaker_id == kim


def test_someone_left_off_the_list_is_not_matched_below_the_binding_score(conn):
    kim = _person(conn, "김", _B)
    _person(conn, "이", _A)
    out = _chosen(conn, {"S0": _at(0.7, axis=5)}, kim)
    assert (out["S0"].speaker_id, out["S0"].suggested_speaker_id) == (None, None)


def test_in_the_middle_band_one_participant_takes_only_the_closest_voice(conn):
    kim = _person(conn, "김", _A)
    out = _chosen(conn, {"S0": _at(0.74, axis=2), "S1": _at(0.78, axis=3)}, kim)
    assert out["S1"].speaker_id == kim
    assert (out["S0"].speaker_id, out["S0"].suggested_speaker_id) == (None, kim)


def test_a_participant_already_found_does_not_take_a_doubtful_second_voice(conn):
    kim = _person(conn, "김", _A)
    out = _chosen(conn, {"S0": _at(0.95, axis=2), "S1": _at(0.78, axis=3)}, kim)
    assert out["S0"].speaker_id == kim
    assert (out["S1"].speaker_id, out["S1"].suggested_speaker_id) == (None, kim)


def test_one_person_split_in_two_is_joined_when_both_halves_match_clearly(conn):
    kim = _person(conn, "김", _A)
    out = _chosen(conn, {"S0": _at(0.95, axis=2), "S1": _at(0.9, axis=3)}, kim)
    assert [out["S0"].speaker_id, out["S1"].speaker_id] == [kim, kim]


def test_each_participant_gets_their_own_voice(conn):
    kim, park = _person(conn, "김", _A), _person(conn, "박", _B)
    out = _chosen(conn, {"S0": _B, "S1": _at(0.77, axis=4), "S2": None}, kim, park)
    assert [out["S0"].speaker_id, out["S1"].speaker_id] == [park, kim]
    assert out["S2"].speaker_id is None and out["S2"].suggested_speaker_id is None


def test_a_participant_without_a_voice_yet_is_not_a_candidate(conn):
    no_voice = seed_speaker(conn, name="새 사람", enrollment_status="ready")
    pending = _person(conn, "등록 중", _A, status="pending")
    out = _chosen(conn, {"S0": _A}, no_voice, pending, "spk_999999")
    assert (out["S0"].speaker_id, out["S0"].suggested_speaker_id) == (None, None)


def test_the_live_preview_looks_only_among_the_participants(conn):
    kim, lee = _person(conn, "김", _at(0.7)), _person(conn, "이", _A)
    only_kim = Participants(speaker_ids=[kim], threshold=0.72)
    assert identify_embedding(conn, _A, _M, 192, 0.6)[0] == lee
    hit = identify_embedding(conn, _A, _M, 192, 0.6, only_kim)
    assert hit[0] == kim and hit[1] == pytest.approx(0.7, abs=1e-3)
    assert identify_embedding(conn, _B, _M, 192, 0.99, only_kim) is None
