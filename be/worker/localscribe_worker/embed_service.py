"""검색 쿼리 임베딩 전용 로컬 서비스.

진입: `python -m localscribe_worker.embed_service [--run-id=<uuid>]` 또는 `localscribe-embed`
콘솔 스크립트(`uv tool install` 경로 — 걷어낸 셀프호스팅 배포가 쓰던 진입점, `pyproject.toml`
참고). `--run-id`는 앱이 `ps`로 읽는 소유 표식일 뿐 여기서는 읽지 않는다 — uvicorn도
`sys.argv`를 보지 않는다.

**import만으로는 설정을 읽지도 모델을 받지도 않는다.** 빌드의 진입점 확인과 테스트가 이 모듈을
import하는데, 모듈 수준에서 만들면 그 자리에서 `DATABASE_URL`을 요구하고 bge-m3(약 2.3 GB)를 받는다.

**모델은 검색하는 동안에만 올라와 있다.** 첫 `/embed`가 적재를 시작시키고, 끝날 때까지는 503으로
답한다(API는 그동안 낱말로만 찾고, 화면이 곧 다시 묻는다). `IDLE_SECONDS` 동안 검색이 없으면
프로세스를 같은 pid로 새로 시작한다. 모델만 지우면 757 MB가 697 MB로 줄 뿐이고, 새로 시작하면
33 MB가 된다(실측).
"""

import functools
import json
import logging
import os
import socket
import sys
import threading

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from . import browser_guard, console
from .config import load_settings
from .models import cache_scan, specs
from .runtime_report import runtime_facts

log = logging.getLogger("localscribe_worker")

# model_readiness의 writer. 감독자가 이 값으로 embed의
# 다운로드를 worker의 것과 구별해 준비 유예를 멈춘다.
EMBED_WRITER = "embed"

# 마지막 검색에서 이만큼 지나면 모델을 내린다. 다시 올리는 데는 6초쯤 걸린다.
IDLE_SECONDS = 180.0
# 새로 시작하는 동안 온 요청이 거절되지 않게, 듣던 소켓을 이 환경변수로 물려준다.
_LISTENER_FD = "LOCALSCRIBE_EMBED_LISTENER_FD"

app = FastAPI()
_settings = functools.cache(load_settings)
# main()이 settings.embed_service_host로 채운다. None이면 loopback만 받는다.
_bind_host: str | None = None
# main()이 띄운 uvicorn 서버. `uvicorn …:app`으로 직접 띄우면 None이고 모델을 내리지 않는다.
_server = None


class OnDemand:
    """처음 부를 때 뒤에서 만들고, 한동안 부르지 않으면 `release`를 부른다."""

    def __init__(self, build, release, idle_seconds: float) -> None:
        self._build, self._release, self._idle_seconds = build, release, idle_seconds
        self._lock = threading.Lock()  # 엔드포인트는 스레드풀에서 돈다
        self._value = None
        self._loading: threading.Thread | None = None
        self._idle: threading.Timer | None = None

    def get(self):
        """만들어 둔 것. 아직이면 만들기 시작하고 None. 만들다 실패했으면 다시 해 본다."""
        with self._lock:
            if self._value is not None:
                self._restart_idle_timer()
            elif self._loading is None or not self._loading.is_alive():
                self._loading = threading.Thread(target=self.load, daemon=True)
                self._loading.start()
            return self._value

    def load(self) -> None:
        value = self._build()
        with self._lock:
            self._value = value
            self._restart_idle_timer()

    def _restart_idle_timer(self) -> None:
        if self._idle is not None:
            self._idle.cancel()
        self._idle = threading.Timer(self._idle_seconds, self._release)
        self._idle.daemon = True
        self._idle.start()


def _build_embedder():
    from .models import downloads

    # 훅은 sentence-transformers를 import하기 **전에** 건다. 훅의 DB 연결은
    # 처음 쓸 때 이 프로세스의 설정(DATABASE_URL)으로 연다.
    downloads.install_hf_progress_hook(EMBED_WRITER)
    from tqdm import tqdm

    from .models.registry import build_text_embedder

    # tqdm의 기본 잠금은 multiprocessing의 보조 프로세스를 띄운다. 새로 시작하면 그것이 남는다.
    tqdm.set_lock(threading.RLock())
    return build_text_embedder(_settings())


def _release() -> None:
    """서버를 멈춘다. 하던 요청을 마치면 main()이 새로 시작한다."""
    if _server is not None:
        _server.should_exit = True


_embedder = OnDemand(_build_embedder, _release, IDLE_SECONDS)


@app.middleware("http")
async def _refuse_browsers(request, call_next):
    """브라우저 금지.

    엔드포인트보다 먼저 돈다 — 거부된 요청은 모델을 깨우지 않는다.
    """
    reason = browser_guard.rejection(request.headers.get, _bind_host)
    if reason is not None:
        return JSONResponse({"detail": reason}, status_code=403)
    return await call_next(request)


class EmbedRequest(BaseModel):
    texts: list[str]


class EmbedResponse(BaseModel):
    model: str
    dimension: int
    vectors: list[list[float]]


@app.get("/health")
def health():
    # 어떤 모델의 벡터를 내는지까지 답한다 — 앱이 이것으로 채택을 판정한다. 모델은 깨우지 않는다.
    settings = _settings()
    return {
        "status": "ok",
        "model": settings.search_embedding_model,
        "dimension": settings.search_embedding_dim,
    }


@app.post("/embed", response_model=EmbedResponse)
def embed(req: EmbedRequest):
    embedder = _embedder.get()
    if embedder is None:
        return JSONResponse({"detail": "the model is loading"}, status_code=503)
    settings = _settings()
    return EmbedResponse(
        model=settings.search_embedding_model,
        dimension=settings.search_embedding_dim,
        vectors=embedder.embed_texts(req.texts),
    )


def _downloaded(model: str) -> bool:
    found = cache_scan.scan_cache(cache_scan.hub_cache_dir(), specs.specs_by_repo()).get(model)
    return found is not None and found.complete


def main() -> None:  # `localscribe-embed` 콘솔 스크립트 / `-m` 진입
    import uvicorn

    # 로깅을 먼저 잡지 않으면 보고가 embed.log에 남지 않는다.
    console.install_logging(level=logging.INFO)
    log.info("runtime %s", json.dumps(runtime_facts()))
    settings = _settings()
    if not _downloaded(settings.search_embedding_model):
        # 처음 설치한 맥이다. 받기가 끝나야 준비된 것으로 보이고, 실패하면 앱이 원인을 보여 준다.
        _embedder.load()
    global _bind_host, _server
    _bind_host = settings.embed_service_host
    config = uvicorn.Config(app, host=settings.embed_service_host, port=settings.embed_service_port)
    inherited = os.environ.pop(_LISTENER_FD, None)
    listener = socket.socket(fileno=int(inherited)) if inherited else config.bind_socket()
    kept = os.dup(listener.fileno())  # uvicorn은 멈출 때 받은 소켓을 닫는다
    _server = uvicorn.Server(config)
    _server.run(sockets=[listener])
    # 종료 신호를 받았으면 uvicorn이 그 신호로 끝낸다. 여기 왔으면 `_release`가 멈춘 것이다.
    log.info("no search for a while — starting over to release the model")
    os.set_inheritable(kept, True)
    os.environ[_LISTENER_FD] = str(kept)
    os.execv(sys.executable, sys.orig_argv)


if __name__ == "__main__":  # pragma: no cover
    main()
