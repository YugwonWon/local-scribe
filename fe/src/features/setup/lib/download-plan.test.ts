import { expect, test } from "vitest";

import type { ModelRow, ModelsView } from "@/features/models/api/types";
import { downloadPlan, neededModels } from "./download-plan";

function row(over: Partial<ModelRow>): ModelRow {
  return {
    role: "stt",
    name: "cohere-transcribe-2",
    backend: "mlx",
    repoId: null,
    inUseFor: [],
    installed: "no",
    sizeBytes: null,
    approxBytes: 1000,
    downloading: null,
    deletable: false,
    job: null,
    ...over,
  };
}

const view = (models: ModelRow[]): ModelsView => ({
  scannedAt: "2026-12-29T00:00:00Z",
  totalBytes: 0,
  pending: false,
  models,
  freeBytes: null,
});

test("필요한 모델은 지금 설정이 쓰는 것과 늘 쓰는 기본 모델이다", () => {
  const rows = neededModels(
    view([
      row({ inUseFor: ["stt"] }),
      row({ name: "tiny" }),
      row({ role: "summary", name: "a", inUseFor: ["summary", "lens"] }),
      row({ role: "summary", name: "b" }),
      row({ role: "search_embedding", name: "bge-m3" }),
    ]),
  );
  expect(rows.map((r) => r.name)).toEqual([
    "cohere-transcribe-2",
    "a",
    "bge-m3",
  ]);
});

test("남은 용량은 덜 받은 만큼만 세고, 받은 모델은 빼고, 모르는 크기가 있으면 말하지 않는다", () => {
  const rows = [
    row({ installed: "yes", sizeBytes: 900 }),
    row({ name: "a", installed: "partial", sizeBytes: 400 }),
    row({
      name: "b",
      downloading: { bytesDone: 250, bytesTotal: 1000 },
      job: {
        id: "job_1",
        type: "download_model",
        status: "running",
        error: null,
      },
    }),
    row({ name: "c" }),
  ];
  const plan = downloadPlan(rows);
  expect(plan.remainingBytes).toBe(600 + 750 + 1000);
  expect(plan.toStart.map((r) => r.name)).toEqual(["a", "c"]);
  expect(plan.running).toBe(true);
  expect(plan.complete).toBe(false);
  expect(
    downloadPlan([...rows, row({ name: "d", approxBytes: null })])
      .remainingBytes,
  ).toBeNull();
});

test("모두 받았을 때만 끝난 것이다", () => {
  expect(downloadPlan([row({ installed: "yes" })]).complete).toBe(true);
  expect(downloadPlan([]).complete).toBe(false);
});
