import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";

import { apiClient } from "@/shared/api/client";
import type { ModelRow } from "@/features/models/api/types";
import { openSetup } from "../lib/setup-state";
import { SetupWizard } from "./setup-wizard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  Reflect.deleteProperty(navigator, "mediaDevices");
});

const SETTINGS = {
  preset: "standard",
  preset_revision: "r",
  language: "ko",
  whisper_model: "cohere-transcribe-2",
  devices: { diarization: "gpu", stt: "gpu" },
  summary_model: "turbo-fieldfare/gemma-4-26b-a4b-it",
  summary_language: "transcript",
  modelReadiness: { updatedAt: null, entries: [] },
};
const CAPS = {
  platform: "darwin",
  arch: "arm64",
  chip: "Apple M5",
  memory_gb: 32,
  gpu_eligible: true,
  turbo_eligible: true,
  recommended_preset: "standard",
};

function row(over: Partial<ModelRow>): ModelRow {
  return {
    role: "stt",
    name: "cohere-transcribe-2",
    backend: "mlx",
    repoId: null,
    inUseFor: ["stt"],
    installed: "no",
    sizeBytes: null,
    approxBytes: 2_000_000_000,
    downloading: null,
    deletable: false,
    job: null,
    ...over,
  };
}
const MODELS = [
  row({}),
  row({
    role: "summary",
    name: SETTINGS.summary_model,
    backend: null,
    inUseFor: ["summary", "lens"],
    approxBytes: 13_000_000_000,
  }),
  row({
    role: "diarization",
    name: "community-1",
    backend: null,
    inUseFor: ["fixed"],
    installed: "yes",
    sizeBytes: 30_000_000,
  }),
];

function setup({
  caps = {},
  models = MODELS,
  freeBytes = 100_000_000_000,
  settings = {},
  autoOpen = true,
}: {
  caps?: Partial<typeof CAPS>;
  models?: ModelRow[];
  freeBytes?: number;
  settings?: Partial<typeof SETTINGS>;
  autoOpen?: boolean;
} = {}) {
  vi.spyOn(apiClient, "get").mockImplementation((async (url: string) => ({
    data:
      url === "/system/capabilities"
        ? { ...CAPS, ...caps }
        : url === "/models"
          ? {
              scannedAt: "2026-12-29T00:00:00Z",
              totalBytes: 0,
              pending: false,
              models,
              freeBytes,
            }
          : { ...SETTINGS, ...settings },
  })) as never);
  const put = vi
    .spyOn(apiClient, "put")
    .mockResolvedValue({ data: SETTINGS } as never);
  const post = vi
    .spyOn(apiClient, "post")
    .mockResolvedValue({ data: {} } as never);
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <SetupWizard autoOpen={autoOpen} />
    </QueryClientProvider>,
  );
  return { put, post };
}

const next = () =>
  fireEvent.click(screen.getByRole("button", { name: "다음" }));

test("처음 켜면 뜨고, 끝까지 가면 다시 뜨지 않는다", async () => {
  setup();
  await screen.findByRole("radio", { name: /표준/, checked: true });
  // 고르지 않은 첫 카드에 초점 테두리가 둘리지 않는다
  expect(screen.getByRole("dialog")).toHaveFocus();
  next();
  await screen.findByRole("list", { name: "필요한 모델" });
  next();
  await screen.findByRole("button", { name: "마이크 확인하기" });
  next();
  expect(await screen.findByText(/동의를 받아야 합니다/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "시작하기" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  cleanup();
  setup();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("도중에 닫아도 다시 뜨지 않고, 설정의 단추로 처음부터 다시 연다", async () => {
  setup();
  fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  act(() => openSetup());
  expect(
    await screen.findByRole("radio", { name: /표준/ }),
  ).toBeInTheDocument();
});

test("브라우저로 보는 개발 화면에서는 저절로 뜨지 않는다", () => {
  setup({ autoOpen: false });
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("권장을 그대로 두면 저장하지 않고, 바꾸면 저장한 뒤 넘어간다", async () => {
  const { put } = setup();
  await screen.findByRole("radio", { name: /표준/, checked: true });
  fireEvent.click(screen.getByRole("radio", { name: /가볍게/ }));
  next();
  await screen.findByRole("list", { name: "필요한 모델" });
  expect(put).toHaveBeenCalledWith("/settings/processing", {
    preset: "light",
    language: "ko",
    summary_language: "transcript",
  });
});

test("macOS가 낮으면 표준을 막고 이유를 적는다", async () => {
  setup({
    caps: { turbo_eligible: false, recommended_preset: "light" },
    settings: { preset: "light" },
  });
  await screen.findByRole("radio", { name: /가볍게/, checked: true });
  const standard = screen.getByRole("radio", { name: /표준/ });
  expect(standard).toBeDisabled();
  expect(
    within(standard).getByText("macOS 26부터 사용할 수 있습니다"),
  ).toBeTruthy();
});

test("필요한 모델만 한 번에 받는다 — 이미 있는 것은 요청하지 않는다", async () => {
  const { post } = setup();
  await screen.findByRole("radio", { name: /표준/, checked: true });
  next();
  fireEvent.click(
    await screen.findByRole("button", { name: "모두 다운로드 · 약 15.0 GB" }),
  );
  await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
  expect(post.mock.calls.map((c) => c[0])).toEqual([
    "/models/download",
    "/models/download",
  ]);
  expect(post.mock.calls[0][1]).toEqual({
    role: "stt",
    name: "cohere-transcribe-2",
    backend: "mlx",
  });
  expect(post.mock.calls[1][1]).toEqual({
    role: "summary",
    name: SETTINGS.summary_model,
  });
});

test("모델 목록은 역할을 먼저 적고 이름은 괄호에 넣는다", async () => {
  setup();
  await screen.findByRole("radio", { name: /표준/, checked: true });
  next();
  const list = await screen.findByRole("list", { name: "필요한 모델" });
  expect(
    within(list).getByText("음성 모델 (Cohere Transcribe 2)"),
  ).toBeInTheDocument();
  expect(within(list).getByText("언어 모델 (Gemma 4 26B)")).toBeInTheDocument();
});

test("디스크가 모자라면 다운로드 전에 알린다", async () => {
  setup({ freeBytes: 5_000_000_000 });
  await screen.findByRole("radio", { name: /표준/, checked: true });
  next();
  expect(
    await screen.findByText("남은 용량이 5.0 GB로 부족합니다."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /모두 다운로드/ })).toBeDisabled();
});

test("마이크를 못 열면 어디서 켜는지 알려 준다", async () => {
  setup();
  await screen.findByRole("radio", { name: /표준/, checked: true });
  next();
  await screen.findByRole("list", { name: "필요한 모델" });
  next();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: vi
        .fn()
        .mockRejectedValue(new DOMException("denied", "NotAllowedError")),
      enumerateDevices: vi.fn().mockResolvedValue([{ kind: "audioinput" }]),
    },
  });
  fireEvent.click(
    await screen.findByRole("button", { name: "마이크 확인하기" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "마이크에서 LocalScribe를 켜 주세요",
  );
});
