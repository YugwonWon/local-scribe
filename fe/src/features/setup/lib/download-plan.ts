import { rowAction } from "@/features/models/lib/actions";
import { hasActiveJob } from "@/features/models/lib/rows";
import type { ModelRow, ModelsView } from "@/features/models/api/types";

/** 지금 설정으로 회의를 처리하는 데 필요한 모델 — 전사·요약·할 일 추출과 늘 쓰는 기본 모델. */
export function neededModels(view: ModelsView): ModelRow[] {
  return view.models.filter(
    (m) => m.inUseFor.length > 0 || (m.role !== "stt" && m.role !== "summary"),
  );
}

export interface DownloadPlan {
  /** 받기 단추가 요청할 행. */
  toStart: ModelRow[];
  /** 받는 중이거나 차례를 기다리는 행이 있는가. */
  running: boolean;
  /** 앞으로 받을 대략 용량. 크기를 모르는 모델이 있으면 null. */
  remainingBytes: number | null;
  /** 필요한 모델이 모두 이 Mac에 있는가. */
  complete: boolean;
}

export function downloadPlan(rows: ModelRow[]): DownloadPlan {
  let remainingBytes: number | null = 0;
  for (const r of rows) {
    if (r.installed === "yes") continue;
    const left = leftBytes(r);
    remainingBytes =
      remainingBytes === null || left === null ? null : remainingBytes + left;
  }
  return {
    toStart: rows.filter((r) => {
      const { kind } = rowAction(r);
      return kind === "download" || kind === "redownload";
    }),
    running: rows.some((r) => r.downloading !== null || hasActiveJob(r)),
    remainingBytes,
    complete: rows.length > 0 && rows.every((r) => r.installed === "yes"),
  };
}

function leftBytes(r: ModelRow): number | null {
  if (r.downloading && r.downloading.bytesTotal > 0)
    return Math.max(0, r.downloading.bytesTotal - r.downloading.bytesDone);
  if (r.approxBytes === null) return null;
  return r.installed === "partial"
    ? Math.max(0, r.approxBytes - (r.sizeBytes ?? 0))
    : r.approxBytes;
}
