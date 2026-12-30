import type { ModelRole, SttBackend } from "@localscribe/contracts";

/**
 * `GET /models` 와이어 타입.
 */
export type InUse = "stt" | "summary" | "lens" | "fixed";
export type Installed = "yes" | "no" | "partial" | "unknown";

/** 논리 키의 마지막 받기·삭제 job. */
export interface ModelJobRef {
  id: string;
  type: "download_model" | "delete_model";
  status: "queued" | "running" | "done" | "failed";
  error: { code: string; message: string } | null;
}

/** 받기·삭제 요청의 논리 키 — repo 풀이에 기대지 않는다. */
export interface ModelKey {
  role: ModelRole;
  name: string;
  backend: SttBackend | null;
}

export interface ModelRow {
  role: ModelRole;
  name: string;
  backend: SttBackend | null;
  repoId: string | null;
  inUseFor: InUse[];
  installed: Installed;
  sizeBytes: number | null;
  approxBytes: number | null;
  downloading: { bytesDone: number; bytesTotal: number } | null;
  deletable: boolean;
  job: ModelJobRef | null;
}

export interface ModelsView {
  scannedAt: string | null;
  totalBytes: number | null;
  pending: boolean;
  models: ModelRow[];
  /** worker가 잰 남은 용량. 못 읽었거나 아직 없으면 null. */
  freeBytes: number | null;
}
