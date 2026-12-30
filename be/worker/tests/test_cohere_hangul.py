"""한글이 없는 결과를 다시 듣는 규칙 — mlx 없이 도는 단위 테스트."""

import sys
from types import SimpleNamespace

import pytest

from localscribe_worker.models import cohere_hangul as ch
from localscribe_worker.models import cohere_mlx as cm
from localscribe_worker.models.base import SpeechSpan
from localscribe_worker.models.cohere_hangul import (
    SecondLook,
    Written,
    is_korean,
    needs_second_look,
)


@pytest.mark.parametrize(
    "language, text, want",
    [
        ("ko", "not where is it not where is it", True),
        ("ko", "对,北大山说的。", True),
        ("ko", "GitHub", True),
        ("ko", "나도 열심히 나도 열심히.", False),
        ("ko", "API 서버 다시 켜 주세요.", False),  # 섞인 영어 단어는 그대로 둔다
        ("ko", "API.", False),
        ("ko", "OK, GPU", False),
        ("ko", "15.", False),
        ("ko", "", False),
        ("en", "not where is it", False),
        ("auto", "not where is it", False),
    ],
)
def test_only_korean_meetings_without_hangul_are_heard_again(language, text, want):
    assert needs_second_look(language, text) is want


def test_english_words_do_not_make_a_line_foreign():
    assert is_korean("API 서버를 GitHub에 올렸습니다. café도요.")
    assert not is_korean("金黄가 명소의 묘.")
    assert not is_korean("Let's go.")
    assert not is_korean("브로아 can actually improve your chance.")
    assert not is_korean("2027. 3. 12.")


# ── SecondLook: 어느 글을 고르는가 ────────────────────────────────────


class Scripted(SecondLook):
    """창마다 정해 둔 (그대로 적은 글, 한글로만 적은 글)을 내는 검사기."""

    def __init__(self, windows):
        super().__init__(model=None)
        self.windows = windows
        self.asked = []

    def write(self, heard, language, max_tokens, *, hangul_only=False, floor=-1e9, min_share=0.0):
        self.asked.append((heard, hangul_only))
        written = self.windows[heard][hangul_only]
        if written is None or written.share < min_share or written.score < floor:
            return None
        return written


@pytest.fixture
def look(monkeypatch):
    core = SimpleNamespace(array=lambda x: x)
    monkeypatch.setitem(sys.modules, "mlx", SimpleNamespace(core=core))
    monkeypatch.setitem(sys.modules, "mlx.core", core)
    monkeypatch.setattr(ch, "encode", lambda model, waves: waves[0])
    monkeypatch.setattr(
        ch, "output", lambda model, heard, i, wave, text, n, language: SimpleNamespace(text=text)
    )

    def run(windows, *, start=1_000, end=3_000, lo=0, hi=10_000):
        scripted = Scripted(windows)
        heard = scripted(lambda a, b: (a, b), start, end, lo, hi)
        return heard, scripted.asked

    return run


def _w(text, score, share):
    return Written(text, 5, score, share)


def test_an_undecided_piece_becomes_the_best_scoring_korean(look):
    # 실제 녹음에서 나온 점수다
    english = _w("not where is it not where is it", -2.3, 0.36)
    heard, _ = look(
        {
            (1_000, 3_000): (english, _w("나도 열어야지. 나도 열어야지.", -5.8, 0.36)),
            (800, 3_200): (_w("나도 열심히 나도 열심히.", -4.2, 0.65), None),
            (400, 3_600): (_w("나도 열심히. 나도 열심히.", -4.6, 0.61), None),
        }
    )
    assert heard.out.text == "나도 열심히 나도 열심히."
    assert (heard.start_ms, heard.end_ms) == (800, 3_200)


def test_plain_english_is_left_alone_after_one_look(look):
    heard, asked = look({(1_000, 3_000): (_w("where is it?", -0.4, 0.01), None)})
    assert heard is None
    assert asked == [((1_000, 3_000), False)]


def test_korean_that_fits_much_worse_is_not_chosen(look):
    english = _w("The Kruger National.", -0.6, 0.12)
    korean = _w("그 쿰그라 쿰.", -16.1, 0.12)
    windows = {w: (english, korean) for w in ((1_000, 3_000), (800, 3_200), (400, 3_600))}
    assert look(windows)[0] is None


def test_a_close_score_alone_does_not_make_it_korean(look):
    # 짧은 영어 조각은 한글로 적어도 점수가 가깝다. 첫 글자가 한글일 확률까지 낮으면 영어다.
    english = _w("such as the use.", -1.4, 0.06)
    korean = _w("셔츠 유스.", -5.2, 0.06)
    windows = {w: (english, korean) for w in ((1_000, 3_000), (800, 3_200), (400, 3_600))}
    assert look(windows)[0] is None


def test_a_wider_window_stays_between_the_neighbours(look):
    english = _w("Thank you.", -2.4, 0.35)
    korean = _w("감사합니다.", -5.0, 0.35)
    heard, asked = look(
        {(1_000, 3_000): (english, korean), (900, 3_000): (english, korean)}, lo=900, hi=3_000
    )
    assert heard.out.text == "감사합니다."
    assert {window for window, _ in asked} == {(1_000, 3_000), (900, 3_000)}


def test_no_hangul_anywhere_keeps_the_first_result(look):
    arabic = _w("بسم الله.", -1.1, 0.26)
    empty = _w("", -0.5, 0.26)
    windows = {w: (arabic, empty) for w in ((1_000, 3_000), (800, 3_200), (400, 3_600))}
    assert look(windows)[0] is None


def test_a_result_with_chinese_letters_is_written_again_in_hangul(look):
    chinese = _w("新皇冠门随庙。", -9.0, 0.5)
    mixed = _w("金黄가 명소의 묘.", -5.0, 0.6)
    heard, _ = look(
        {
            (1_000, 3_000): (chinese, None),
            (800, 3_200): (mixed, _w("금빛 가면 속의 묘.", -8.0, 0.6)),
            (400, 3_600): (mixed, None),
        }
    )
    assert heard.out.text == "금빛 가면 속의 묘."


# ── transcribe_spans: 언제 다시 듣고 무엇을 남기는가 ──────────────────


def _piece(text, start, end):
    words = text.split()
    step = (end - start) // max(1, len(words))
    timed = [(w, start + i * step, start + (i + 1) * step) for i, w in enumerate(words)]
    return cm.PieceResult(text=text, timed=timed)


def _transcribe(texts, look_again, language="ko"):
    spans = [SpeechSpan(1_000, 3_000), SpeechSpan(4_000, 6_000), SpeechSpan(7_000, 9_000)]
    by_start = dict(zip((s.start_ms for s in spans), texts, strict=True))
    words, stats = cm.transcribe_spans(
        spans,
        language,
        lambda a, b: _piece(by_start[a], a, b),
        lambda a, b: [1.0] * ((b - a) // 10),
        max_chunk_ms=35_000,
        split_long=True,
        retry=True,
        audio_end_ms=12_000,
        look_again=look_again,
    )
    return "".join(w.text for w in words).strip(), stats


def test_a_line_without_hangul_is_replaced_and_its_neighbours_are_kept():
    asked = []

    def look_again(start, end, lo, hi):
        asked.append((start, end, lo, hi))
        return _piece("나도 열심히", start, end)

    text, stats = _transcribe(["안녕하세요", "not where is it", "API 서버 켜 주세요"], look_again)
    assert text == "안녕하세요 나도 열심히 API 서버 켜 주세요"
    assert asked == [(4_000, 6_000, 3_000, 7_000)]
    assert (stats["n_relooked"], stats["n_in_korean"]) == (1, 1)


def test_the_last_piece_may_reach_the_end_of_the_audio():
    asked = []
    _transcribe(["네", "네", "where is it"], lambda *a: asked.append(a))
    assert asked == [(7_000, 9_000, 6_000, 12_000)]


@pytest.mark.parametrize("answer", ["none", "raises"])
def test_english_stays_when_the_second_look_says_nothing(answer):
    def look_again(*_):
        if answer == "raises":
            raise RuntimeError("out of memory")
        return None

    text, stats = _transcribe(["네", "Let's go.", "네"], look_again)
    assert text == "네 Let's go. 네"
    assert (stats["n_relooked"], stats["n_in_korean"]) == (1, 0)


def test_other_languages_are_never_heard_again():
    def look_again(*_):
        raise AssertionError("must not be called")

    text, _ = _transcribe(["Hello.", "Let's go.", "Bye."], look_again, language="en")
    assert text == "Hello. Let's go. Bye."
