"""전사 엔진 둘(Cohere, Whisper)이 같이 쓰는 MLX 메모리 상한."""

from __future__ import annotations

import os

# 다 쓴 버퍼를 다시 쓰려고 들고 있는 양. MLX의 기본값은 메모리 상한과 같은데, 발화마다 길이가 달라
# 대부분 다시 쓰이지 못한다. 그대로 두면 회의가 길수록 상한까지 쌓인다(68분 회의에서 8GB가 16GB로).
# 실제 계산에는 4.3GB만 쓴다. 8분 녹음으로 재면 256MB와 1GB로 묶었을 때 모두 결과와 속도가 같다.
CACHE_LIMIT_BYTES = 512 * 1024**2


def limit_mlx_memory(limit: int | None = None) -> None:
    """계산에 쓰는 메모리는 `limit`(기본: 물리 메모리의 절반), 들고 있는 빈 버퍼는
    `CACHE_LIMIT_BYTES`까지로 묶는다."""
    import mlx.core as mx

    if limit is None:
        limit = int(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") * 0.5)
    mx.set_memory_limit(limit)
    mx.set_cache_limit(min(limit, CACHE_LIMIT_BYTES))
