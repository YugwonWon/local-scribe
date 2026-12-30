"""들고 있는 빈 버퍼를 따로 묶지 않으면 회의가 길수록 메모리가 상한까지 쌓인다."""

import sys
import types

import pytest

from localscribe_worker.models.mlx_memory import CACHE_LIMIT_BYTES, limit_mlx_memory


@pytest.fixture
def limits(monkeypatch):
    seen: dict[str, int] = {}
    core = types.ModuleType("mlx.core")
    core.set_memory_limit = lambda n: seen.__setitem__("memory", n)
    core.set_cache_limit = lambda n: seen.__setitem__("cache", n)
    mlx = types.ModuleType("mlx")
    mlx.core = core
    monkeypatch.setitem(sys.modules, "mlx", mlx)
    monkeypatch.setitem(sys.modules, "mlx.core", core)
    return seen


def test_cache_is_limited_separately_from_the_work_memory(limits):
    limit_mlx_memory(16 * 1024**3)
    assert limits == {"memory": 16 * 1024**3, "cache": CACHE_LIMIT_BYTES}


def test_default_is_half_of_the_machine(limits):
    limit_mlx_memory()
    assert limits["memory"] > CACHE_LIMIT_BYTES
    assert limits["cache"] == CACHE_LIMIT_BYTES


def test_cache_never_exceeds_a_small_memory_limit(limits):
    limit_mlx_memory(256 * 1024**2)
    assert limits["cache"] == 256 * 1024**2
