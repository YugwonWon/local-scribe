import type { ModelRow } from "../api/types";
import { hasActiveJob } from "./rows";
import { tr, trServer } from "@/shared/i18n/tr";

/**
 * 모델 행의 버튼과 오류 문구. 디스크 부족만 worker 문구를 그대로
 * 보인다 — 사전 검사 문구에는 남은·필요 용량이, 받는 도중 찬 경우엔 그 사실이 들어 있다.
 */
export type RowActionKind =
  | "download"
  | "redownload"
  | "cancel"
  | "delete"
  | null;

export function rowAction(r: ModelRow): {
  kind: RowActionKind;
  reason: string | null;
} {
  if (
    r.downloading !== null ||
    (hasActiveJob(r) && r.job?.type === "download_model")
  )
    return { kind: "cancel", reason: null };
  if (hasActiveJob(r)) return { kind: null, reason: null };
  if (r.installed === "no") return { kind: "download", reason: null };
  if (r.installed === "partial") return { kind: "redownload", reason: null };
  if (r.installed !== "yes") return { kind: null, reason: null };
  if (r.deletable) return { kind: "delete", reason: null };
  // 설정에서 쓰는 모델(과 고정 모델)은 행의 배지가 이미 이유를 말한다 — 사유를 겹쳐 적지 않는다.
  // 배지로는 알 수 없는 경우(처리 중인 작업이 쓰는 모델)만 흐린 사유를 붙인다.
  if (r.inUseFor.length > 0) return { kind: null, reason: null };
  return { kind: null, reason: tr("처리 중인 작업에서 사용하고 있습니다") };
}

export function jobErrorText(r: ModelRow): { text: string } | null {
  const j = r.job;
  if (j === null || j.status !== "failed" || j.error === null) return null;
  const code = j.error.code;
  if (code === "download_cancelled") return null;
  if (j.type === "download_model" && r.installed === "yes") return null; // 그 뒤에 받아졌다
  if (code === "DISK_FULL") return { text: trServer(j.error.message) };
  if (code === "model_in_use")
    return {
      text: tr("처리 중인 작업에서 사용하고 있어 삭제하지 않았습니다."),
    };
  // 앱 번들이 깨졌다 — 다시 받아도 풀리지 않는다 (worker는 hub로 가지 않는다).
  if (code === "diarization_bundle_missing") {
    return {
      text: tr(
        "앱에 포함된 화자 분리 모델을 찾을 수 없습니다. 앱을 다시 설치해 주세요.",
      ),
    };
  }
  return j.type === "delete_model"
    ? { text: tr("삭제하지 못했습니다.") }
    : {
        text: tr(
          "다운로드하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.",
        ),
      };
}

export function conflictText(code: string | undefined): string | null {
  switch (code) {
    case "model_in_use_by_settings":
      return tr(
        "현재 설정에서 사용하고 있습니다. 다른 모델로 변경한 뒤 삭제할 수 있습니다.",
      );
    case "model_in_use_by_job":
      return tr(
        "처리 중인 작업에서 사용하고 있습니다. 작업이 끝난 뒤 삭제할 수 있습니다.",
      );
    case "model_busy":
      return tr("이 모델에 대한 다른 작업이 진행 중입니다.");
    default:
      return null;
  }
}

export function exceedsFreeSpace(
  r: ModelRow,
  freeBytes: number | null,
): boolean {
  return (
    r.installed !== "yes" &&
    r.approxBytes !== null &&
    freeBytes !== null &&
    r.approxBytes > freeBytes
  );
}
