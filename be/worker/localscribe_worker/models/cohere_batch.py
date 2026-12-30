"""조각 여러 개를 한꺼번에 전사한다.

mlx-audio 0.6.12의 `Model.generate`는 한 번에 소리 하나만 받지만, 그 안의 인코더와 디코더는 길이가
다른 소리를 여러 줄로 받아 짧은 줄의 남는 자리를 가린다. 여기서는 `generate`가 35초 이하의 소리
하나에 하는 일을 여러 줄에 한다. 단어 시각은 줄마다 따로 맞춘다.

실측 (한국어 4분, 다른 작업과 GPU를 나눠 쓰는 상태): 하나씩 29.2초, 4개씩 13.4초이고
글이 구두점까지 같다. 최대 메모리는 4.5 → 4.9 GB. 8개씩은 11.8초지만 구두점 세 곳이 달라진다.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from types import SimpleNamespace

BATCH_SIZE = 4


@dataclass
class Encoded:
    """소리 여러 개를 인코더에 넣은 결과. 길이가 다르면 짧은 줄의 남는 자리를 가린다."""

    features: object
    lengths: object
    memory: object
    valid: object
    states: dict


def encode(model, waves: Sequence) -> Encoded:
    features, lengths = model._frontend(waves)
    features = features.astype(model.model["encoder"].subsampler.layers[0].weight.dtype)
    encoded, valid, states = model.encode(features, lengths, timestamps=True)
    return Encoded(features, lengths, model.model["decoder"].proj(encoded), valid, states)


def output(
    model, heard: Encoded, i: int, wave, text: str, n_tokens: int, language: str
) -> SimpleNamespace:
    """`heard`의 `i`번째 줄에 글을 맞춰 단어 시각을 단다. 모양은 `generate`의 결과와 같다."""
    import numpy as np
    from mlx_audio.stt.models.cohere_asr_v2.alignment import (
        QUIET_EDGE_MIN_DURATION,
        ReferenceAligner,
        _detect_quiet_spans,
        _frame_rms,
    )
    from mlx_audio.stt.models.cohere_asr_v2.cohere_asr_v2 import _assign_timed_words

    config, rate, frontend = model.config, model.sample_rate, model._frontend.config
    aligner = ReferenceAligner(
        model._tokenizer,
        window=config.word_boundary_window_frames,
        penalty=config.word_boundary_penalty,
        min_duration=config.word_boundary_min_duration_frames,
        subsampling_factor=config.encoder_config["subsampling_factor"],
        alignment_tokenizer=model._alignment_tokenizer,
        hop_duration=frontend.hop_length / frontend.sample_rate,
    )
    samples, length = np.asarray(wave), int(heard.lengths[i].item())
    ctc, boundary = model._alignment_logits(
        {layer: state[i : i + 1] for layer, state in heard.states.items()},
        heard.features[i : i + 1],
        length,
    )
    timed, unaligned, error = aligner.align_across(
        None,
        language,
        [
            {
                "ctc": ctc,
                "boundary": boundary,
                "length": length,
                "offset": 0.0,
                "text": text,
                "silence_spans": _detect_quiet_spans(samples, rate),
                "edge_silence_spans": _detect_quiet_spans(
                    samples, rate, min_duration=QUIET_EDGE_MIN_DURATION
                ),
                "frame_rms": _frame_rms(samples, rate),
            }
        ],
    )
    segment = {"start": 0.0, "end": len(samples) / rate, "text": text}
    _assign_timed_words([segment], timed)
    return SimpleNamespace(
        text=text,
        segments=[segment],
        generation_tokens=n_tokens,
        unaligned_words=unaligned,
        alignment_error=error,
    )


def generate_batch(
    model, waves: Sequence, *, language: str, max_tokens: int
) -> list[SimpleNamespace]:
    """`waves`(각각 35초 이하, mx.array)의 결과. 줄마다 `generate(word_timestamps=True)`와 같다."""
    import mlx.core as mx

    heard = encode(model, waves)
    cache = model.make_cache()

    def following(ids):
        logits = model.decode(ids, heard.memory, heard.valid, cache)[:, -1]
        tokens = mx.argmax(logits, axis=-1)
        mx.async_eval(tokens)
        return tokens

    rows: list[list[int]] = [[] for _ in waves]
    unfinished = set(range(len(waves)))
    tokens = following(mx.array([model.prompt_tokens(language, "verbatim")] * len(waves)))
    for _ in range(max_tokens):
        ahead = following(tokens[:, None])  # 이번 토큰을 읽는 동안 GPU가 쉬지 않게 먼저 시킨다
        for i, token in enumerate(tokens.tolist()):
            if token == model.config.eos_token_id:
                unfinished.discard(i)
            elif i in unfinished:
                rows[i].append(token)
        if not unfinished:
            break
        tokens = ahead

    texts = [model._tokenizer.decode(row, skip_special_tokens=True).strip() for row in rows]
    return [
        output(model, heard, i, wave, text, len(row), language)
        for i, (wave, text, row) in enumerate(zip(waves, texts, rows, strict=True))
    ]
