"""한국어 회의인데 한글이 하나도 없는 결과를 한 번 더 듣는다.

언어를 한국어로 지정해도 모델은 짧고 흐린 말을 발음이 비슷한 다른 언어로 적을 때가 있다. 실제 녹음의
1.6초짜리 "나도 열심히 나도 열심히"는 앞뒤를 0.2초씩 붙이면 "not where is it not where is it",
0.4초씩 붙이면 한국어로 나왔다. 이때도 모델은 첫 글자가 한글일 확률을 20% 넘게 보고 있었다.

그래서 한글이 없는 결과가 나오면 다른 글자를 막고 다시 적어 점수(토큰 로그 확률의 합)를 견준다.
한국어일 가능성이 있고 점수도 비슷하면 한국어로 정하고, 앞뒤를 조금 더 넣어 들은 것까지 합쳐 점수가
가장 좋은 한국어를 고른다. 아니면 진짜 영어로 보고 그대로 둔다. 문장에 섞인 영어 단어는 그대로다.

실측(공개 낭독 자료를 0.7~4초로 자른 것): 영어 조각 250개 중 바뀐 것은 9개로, 모두
문장을 1.4초보다 짧게 토막 낸 것이었다. 흐리게 만든 한국어 720개 중 4개가 다른 언어로 나왔고, 그때
첫 글자가 한글일 확률은 26~54%였다.
"""

from __future__ import annotations

import math
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass

from .cohere_batch import encode, output

# 조각 앞뒤로 더 넣어 볼 길이. 조각에는 이미 앞뒤 200 ms가 붙어 있다(stt_spans.PAD_MS).
MARGINS_MS = (0, 200, 600)
# 첫 글자가 한글일 확률. 처음 들을 때 이보다 낮으면 더 보지 않는다.
MIN_SHARE = 0.05
# 앞뒤를 넓혀 들어도 스스로 한국어로 적지 않으면, 이만큼은 되어야 한국어로 정한다.
SHARE = 0.2
# 한국어로 적은 글의 점수가 원래 글보다 이만큼 넘게 낮으면 진짜 다른 언어다.
CLOSE = 7.0
# 한글 음절(U+AC00~D7A3)의 UTF-8 첫 바이트. 어휘에 없는 음절은 바이트 토큰으로 나온다.
_HANGUL_LEAD_BYTES = frozenset({"<0xEA>", "<0xEB>", "<0xEC>", "<0xED>"})


def _is_hangul(char: str) -> bool:
    return "가" <= char <= "힣" or "ㄱ" <= char <= "ㆎ" or "ᄀ" <= char <= "ᇿ"


def _letters(text: str) -> list[str]:
    return [c for c in text if unicodedata.category(c).startswith("L")]


def has_hangul(text: str) -> bool:
    return any(_is_hangul(c) for c in text)


def is_korean(text: str) -> bool:
    """글자의 3분의 1 이상이 한글이고 나머지는 라틴 글자인가. 영어 단어가 섞인 한국어는 한국어다."""
    letters = _letters(text)
    hangul = sum(_is_hangul(c) for c in letters)
    return 0 < hangul >= len(letters) / 3 and all(
        _is_hangul(c) or unicodedata.name(c, "").startswith("LATIN") for c in letters
    )


def needs_second_look(language: str, text: str) -> bool:
    """한국어로 지정했는데 글자가 있고 한글은 없는가. API, OK처럼 대문자뿐인 말은 그대로 둔다."""
    if language != "ko" or has_hangul(text):
        return False
    letters = _letters(text)
    return bool(letters) and not all(c.isupper() for c in letters)


@dataclass(frozen=True)
class Written:
    text: str
    n_tokens: int
    score: float  # 토큰 로그 확률의 합
    share: float  # 첫 글자가 한글일 확률


@dataclass(frozen=True)
class Heard:
    """한국어로 정한 결과. `out`은 `generate`의 결과와 같은 모양이고 시각은 `start_ms`부터 잰다."""

    out: object
    start_ms: int
    end_ms: int


class SecondLook:
    """모델 하나에 묶인 검사기. 토큰 표는 처음 쓸 때 한 번 만든다."""

    def __init__(self, model) -> None:
        self._model = model
        self._tables = None

    def _token_tables(self, size: int):
        """(한글이 아닌 글자가 든 토큰, 한글로 시작할 수 있는 토큰)."""
        import mlx.core as mx

        if self._tables is None:
            foreign, hangul = [False] * size, [False] * size
            for token, i in self._model._tokenizer.get_vocab().items():
                if i >= size:
                    continue
                if token.startswith("<") and token.endswith(">"):  # <|ko|>, <0xEA>
                    hangul[i] = token in _HANGUL_LEAD_BYTES
                    continue
                letters = _letters(token)
                hangul[i] = bool(letters) and _is_hangul(letters[0])
                foreign[i] = any(not _is_hangul(c) for c in letters)
            self._tables = mx.array(foreign), mx.array(hangul)
        return self._tables

    def write(
        self,
        heard,
        language: str,
        max_tokens: int,
        *,
        hangul_only: bool = False,
        floor: float = -math.inf,
        min_share: float = 0.0,
    ) -> Written | None:
        """인코더 결과를 글로 적는다. `floor`나 `min_share`에 못 미치거나 끝을 내지 못하면 None."""
        import mlx.core as mx

        model = self._model
        cache = model.make_cache()
        ids = mx.array([model.prompt_tokens(language, "verbatim")])
        row: list[int] = []
        score, share = 0.0, 0.0
        for step in range(max_tokens):
            logits = model.decode(ids, heard.memory, heard.valid, cache)[0, -1].astype(mx.float32)
            logp = logits - mx.logsumexp(logits)
            foreign, hangul = self._token_tables(logp.shape[-1])
            if step == 0:
                share = float(mx.sum(mx.where(hangul, mx.exp(logp), 0.0)).item())
                if share < min_share:
                    return None
            allowed = mx.where(foreign, -mx.inf, logp) if hangul_only else logp
            token = int(mx.argmax(allowed).item())
            score += float(logp[token].item())
            if score < floor:
                return None
            if token == model.config.eos_token_id:
                text = model._tokenizer.decode(row, skip_special_tokens=True).strip()
                return Written(text, len(row), score, share)
            row.append(token)
            ids = mx.array([[token]])
        return None

    def __call__(
        self,
        samples: Callable[[int, int], object],
        start_ms: int,
        end_ms: int,
        lo_ms: int,
        hi_ms: int,
        *,
        language: str = "ko",
        max_tokens: int = 200,
    ) -> Heard | None:
        """[start, end) 조각을 다시 듣는다. 한국어로 정했으면 그 결과, 아니면 None.

        `lo_ms`와 `hi_ms`는 이웃 조각의 경계다. 남의 말이 섞이지 않게 그 안에서만 앞뒤를 넓힌다.
        """
        import mlx.core as mx

        floor = -math.inf
        likely = False
        best = None
        seen: set[tuple[int, int]] = set()
        for margin in MARGINS_MS:
            window = (
                min(start_ms, max(lo_ms, start_ms - margin)),
                max(end_ms, min(hi_ms, end_ms + margin)),
            )
            if window in seen:
                continue
            first = not seen
            seen.add(window)
            wave = mx.array(samples(*window))
            heard = encode(self._model, [wave])
            free = self.write(heard, language, max_tokens, min_share=MIN_SHARE if first else 0.0)
            if first:
                if free is None:
                    return None
                floor = free.score - CLOSE
            korean = free
            if free is None or not is_korean(free.text):
                korean = self.write(heard, language, max_tokens, hangul_only=True, floor=floor)
                likely = likely or (korean is not None and korean.share >= SHARE)
            else:
                likely = True
            if korean is None or not is_korean(korean.text) or korean.score < floor:
                continue
            if best is None or korean.score > best[1].score:
                best = heard, korean, wave, window
        if best is None or not likely:
            return None
        heard, korean, wave, window = best
        out = output(self._model, heard, 0, wave, korean.text, korean.n_tokens, language)
        return Heard(out, *window)
