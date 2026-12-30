"""turbo-fieldfare 요약 엔진의 설치 — Gemma 4 26B-A4B를 약 2GB 메모리로 돌리는 Metal 프로그램.

프로그램은 둘이고 앱에 실려 온다(`TURBO_FIELDFARE_DIR`, desktop/scripts/build-llm.sh).

- `TurboFieldfareRepack` — 모델을 받으면서 이 엔진의 형식으로 바꿔 쓴다. 여기서 부른다.
- `TurboFieldfareServer` — 로컬 HTTP 서버. `turbo_entry.py`가 부른다.

**모델을 다른 모델과 같은 HF 캐시 모양에 둔다** —
`<hub>/models--turbo-fieldfare--gemma-4-26b-a4b-it/snapshots/<리비전>.gturbo/`. 그래서 목록·용량·
삭제·"받음" 판정이 이 모델만을 위한 화면이나 코드 없이 그대로 돈다(`cache_scan.py`).
받기 프로그램은 `<이름>.partial`에 쓰다가 검사까지 끝나면 한 번에 이름을 바꾸므로, 최종 이름의
폴더가 있으면 다 받은 것이다.

worker 부모(inventory)도 import하는 모듈이라 무거운 것을 끌어오지 않는다.
"""

from __future__ import annotations

import json
import logging
import os
import platform
import re
import shutil
import subprocess
import sys
import threading
import time

from .. import errors
from . import cache_scan, disk, specs

log = logging.getLogger("localscribe_worker")

SERVER_BIN = "TurboFieldfareServer"
INSTALLER_BIN = "TurboFieldfareRepack"
# 엔진이 쓰는 Metal 4가 macOS 26부터다.
MIN_MACOS = 26

# 설치된 크기에 받기 프로그램이 요구하는 여유(1 GiB)를 더한 값 — SupportedModelSource.swift.
_REQUIRED_BYTES = 14_291_921_884 + 1_073_741_824
_POLL_SECONDS = 0.5
_STOP_SECONDS = 10.0
_UNITS = {"B": 1, "KiB": 1024, "MiB": 1024**2, "GiB": 1024**3}
_PROGRESS = re.compile(r"\[install\] ([\d.]+) (B|KiB|MiB|GiB) of ([\d.]+) (B|KiB|MiB|GiB) \(")
# 받기 프로그램이 디스크 부족을 알리는 말 (Errors.swift의 diskSpaceInsufficient).
_DISK_WORDS = ("disk space", "free space", "No space left")


def macos_major() -> int:
    try:
        return int(platform.mac_ver()[0].split(".")[0])
    except ValueError:
        return 0


def unsupported_reason() -> str | None:
    """이 Mac에서 못 돌리는 이유. 돌릴 수 있으면 None."""
    if sys.platform != "darwin" or platform.machine() != "arm64":
        return "Gemma 4 26B 요약은 Apple Silicon Mac에서만 사용할 수 있습니다."
    if macos_major() < MIN_MACOS:
        return f"Gemma 4 26B 요약은 macOS {MIN_MACOS} 이상에서만 사용할 수 있습니다."
    return None


def engine_binary(name: str) -> str:
    """앱에 실린 프로그램의 절대 경로. 못 쓰는 상태면 PERMANENT — 다시 해도 같다."""
    reason = unsupported_reason()
    folder = os.environ.get("TURBO_FIELDFARE_DIR")
    path = os.path.join(folder, name) if folder else None
    if reason is None and (path is None or not os.access(path, os.X_OK)):
        reason = "요약 엔진이 앱에 없습니다. 앱을 다시 설치해 주세요."
    if reason is not None:
        raise errors.WorkerError(
            errors.LLM_SERVER_START_FAILED, reason, errors.ErrorKind.PERMANENT
        )
    return path


def engine_env() -> dict[str, str]:
    """이 프로세스가 강제 종료되면 엔진도 끝나게 한다 (desktop/scripts/llm/ExitWithParent.swift)."""
    return {**os.environ, "TURBO_FIELDFARE_PARENT_PID": str(os.getpid())}


def model_dir(root: str | None = None) -> str:
    return os.path.join(
        root or cache_scan.hub_cache_dir(),
        cache_scan.repo_folder(specs.TURBO_SUMMARY_MODEL),
        "snapshots",
        specs.TURBO_SNAPSHOT,
    )


def is_installed(root: str | None = None) -> bool:
    path = model_dir(root)
    return all(os.path.exists(os.path.join(path, rel)) for rel in specs.TURBO_REQUIRED)


def ensure_receipt(run=subprocess.run) -> None:
    """모델 폴더가 옮겨졌으면 다시 검사한다.

    엔진은 검사받은 자리와 지금 자리가 다르면 켜지지 않는다. Mac을 옮기거나 다른 Mac에서 받은 폴더를
    그대로 넣은 경우가 그렇다. 13GB를 다시 받는 대신 파일을 한 번 훑어(약 12초) 확인서를 새로 쓴다.
    """
    path = model_dir()
    receipt = os.path.join(path, "verified-install.json")
    try:
        with open(receipt, encoding="utf-8") as f:
            if json.load(f).get("modelDirectoryPath") == path:
                return
    except (OSError, ValueError, AttributeError):
        pass
    log.info("the summary model folder has moved — verifying it again")
    done = run(
        [engine_binary(INSTALLER_BIN), "--verify-install", "--input-gturbo", path],
        capture_output=True,
        text=True,
    )
    if done.returncode != 0:
        raise errors.WorkerError(
            errors.LLM_SERVER_START_FAILED,
            "요약 모델 파일이 손상되었습니다. "
            "처리 설정에서 이 모델을 삭제한 뒤 다시 다운로드해 주세요. "
            f"({done.stderr.strip()[-200:]})",
            errors.ErrorKind.PERMANENT,
        )


def _progress_of(line: str) -> tuple[int, int] | None:
    m = _PROGRESS.search(line)
    if m is None:
        return None
    return (
        int(float(m.group(1)) * _UNITS[m.group(2)]),
        int(float(m.group(3)) * _UNITS[m.group(4)]),
    )


def _install_command(output: str) -> list[str]:
    """이어받을 것이 온전하면 이어받는다. 반쪽만 남았으면 지우고 새로 받는다.

    받기 프로그램은 `.partial` 폴더와 `.resume.json`이 **함께** 있어야 이어받고, 하나만 있으면
    어느 옵션으로도 진행하지 못한다.
    """
    command = [engine_binary(INSTALLER_BIN), "--output", output]
    partial, checkpoint = f"{output}.partial", f"{output}.resume.json"
    if os.path.isdir(partial) and os.path.isfile(checkpoint):
        return [*command, "--resume"]
    shutil.rmtree(partial, ignore_errors=True)
    if os.path.exists(checkpoint):
        os.remove(checkpoint)
    return command


def _terminate(proc) -> None:
    if proc.poll() is not None:
        return
    proc.terminate()
    try:
        proc.wait(timeout=_STOP_SECONDS)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()


def install(
    report,
    *,
    stall_seconds: float,
    cancel=None,
    root: str | None = None,
    popen=subprocess.Popen,
    clock=time.monotonic,
) -> None:
    """모델을 받아 설치한다. 이미 있으면 아무것도 하지 않는다.

    `report`는 `downloads.report_download`가 내주는 보고자다 — 진행이 다른 모델과 같은 자리에 뜬다.
    `cancel()`이 참이면 멈추고 `DownloadCancelled`를 던진다. 받은 만큼은 남아서 다음에 이어받는다.
    """
    from . import downloads

    if is_installed(root):
        return
    output = model_dir(root)
    command = _install_command(output)
    os.makedirs(os.path.dirname(output), exist_ok=True)
    if "--resume" not in command:
        disk.check_free_space(output, _REQUIRED_BYTES)

    proc = popen(
        command,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
        env=engine_env(),
    )
    state = {"done": 0, "moved": clock(), "tail": []}

    def _read() -> None:
        for line in proc.stderr:
            state["moved"] = clock()
            seen = _progress_of(line)
            if seen is None:
                state["tail"] = [*state["tail"], line.strip()][-3:]
                report.touch()
                continue
            done, total = seen
            report.progress(done - state["done"], total)
            state["done"] = done

    reader = threading.Thread(target=_read, name="turbo-install-progress", daemon=True)
    reader.start()
    try:
        while proc.poll() is None:
            if cancel is not None and cancel():
                raise downloads.DownloadCancelled(specs.TURBO_SUMMARY_MODEL)
            if stall_seconds > 0 and clock() - state["moved"] >= stall_seconds:
                raise errors.WorkerError(
                    errors.MODEL_DOWNLOAD_FAILED,
                    f"요약 모델 다운로드가 {int(stall_seconds)}초 동안 멈춰 있습니다.",
                    errors.ErrorKind.TRANSIENT,
                )
            time.sleep(_POLL_SECONDS)
    finally:
        _terminate(proc)
        reader.join(timeout=_STOP_SECONDS)

    if proc.returncode == 0 and is_installed(root):
        return
    detail = " / ".join(state["tail"]) or f"exit {proc.returncode}"
    log.warning("turbo install failed: %s", detail)
    if any(word in detail for word in _DISK_WORDS):
        disk.check_free_space(output, _REQUIRED_BYTES)
    raise errors.WorkerError(
        errors.MODEL_DOWNLOAD_FAILED, detail[:500], errors.ErrorKind.TRANSIENT
    )
