import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, apiClient } from "@/shared/api/client";

vi.mock("@/shared/ui/use-toast", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/ui/use-toast")>();
  return { ...actual, toast: vi.fn() };
});

import { toast } from "@/shared/ui/use-toast";
import {
  useCancelExtraction,
  useRetryExtraction,
} from "@/features/lens/api/lenses";
import {
  useCancelProcessing,
  useCancelSummary,
  useReindexMeeting,
} from "./meetings";

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(toast).mockClear();
});

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

// 실패해도 버튼만 다시 살아나던 동작들. 서버 영문 문구는 싣지 않고 한글 제목만 띄운다.
const CASES = [
  ["useCancelProcessing", useCancelProcessing, "취소하지 못했습니다."],
  ["useReindexMeeting", useReindexMeeting, "다시 색인하지 못했습니다."],
  ["useCancelSummary", useCancelSummary, "요약을 취소하지 못했습니다."],
  [
    "useRetryExtraction",
    useRetryExtraction,
    "할 일·결정·약속 찾기를 시작하지 못했습니다.",
  ],
  [
    "useCancelExtraction",
    useCancelExtraction,
    "할 일·결정·약속 찾기를 취소하지 못했습니다.",
  ],
] as const;

describe("주요 동작 실패 토스트", () => {
  it.each(CASES)(
    "%s는 실패를 토스트로 알린다",
    async (_name, useHook, title) => {
      vi.spyOn(apiClient, "post").mockRejectedValue(
        new ApiError(409, "job is not cancellable"),
      );
      const { result } = renderHook(() => useHook(), { wrapper });
      act(() => result.current.mutate("mtg_1"));
      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(toast).toHaveBeenCalledWith({ variant: "error", title });
    },
  );
});
