import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { apiClient } from "@/shared/api/client";
import type { env } from "@/shared/config/env";

import type { Meeting } from "../model/types";
import { ExportDialog, type ExportMeeting } from "./export-dialog";

const h = vi.hoisted(() => ({ desktopApi: false }));
vi.mock("@/shared/config/env", async (load) => ({
  env: new Proxy((await load<{ env: typeof env }>()).env, {
    get: (t, k) => (k === "desktopApi" ? h.desktopApi : Reflect.get(t, k)),
  }),
}));

const MEETING: ExportMeeting = {
  id: "mtg_1",
  title: "주간 회의",
  date: "2026-08-27",
  timeRange: "2026-08-27 (목) 10:00 – 10:30",
  attendees: [1, 2],
  topics: ["출시 일정"],
  segments: [],
  overview: "",
  speakerPoints: [],
  openIssues: [],
  speakers: {
    1: { id: "spk_1", name: "박서연", role: "", spk: 1, tint: 1 },
    2: { id: "spk_2", name: "홍길동", role: "", spk: 2, tint: 2 },
  } as Meeting["speakers"],
  utterances: [
    {
      id: "u1",
      spk: 1,
      t: "00:12",
      text: "안녕하세요",
      status: "ok",
      sources: [
        { id: "u1", startMs: 12_000, endMs: 14_000, text: "안녕하세요" },
      ],
    },
    {
      id: "u2",
      spk: 2,
      t: "00:20",
      text: "시작하죠",
      status: "ok",
      sources: [{ id: "u2", startMs: 20_000, endMs: 22_000, text: "시작하죠" }],
    },
  ],
};

let blobs: Blob[];
let anchors: HTMLAnchorElement[];
let revoked: string[];

beforeEach(() => {
  blobs = [];
  anchors = [];
  revoked = [];
  // jsdom에는 objectURL이 없다 — 환경 보충이지 동작 대역이 아니다.
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: (b: Blob) => {
      blobs.push(b);
      return `blob:${blobs.length}`;
    },
    revokeObjectURL: (u: string) => revoked.push(u),
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    anchors.push(this);
  });
});

afterEach(() => {
  h.desktopApi = false;
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const HEADER = "주간 회의\n2026-08-27 (목) 10:00 – 10:30\n\n";

function setup(meeting: ExportMeeting = MEETING, lensesFail = false) {
  const onOpenChange = vi.fn();
  vi.spyOn(apiClient, "get").mockImplementation(((url: string) => {
    if (url.endsWith("/note"))
      return Promise.resolve({
        data: { note: { body_md: "예산 확인", updated_at: "" } },
      });
    if (lensesFail) return Promise.reject(new Error("network down"));
    return Promise.resolve({
      data: {
        items: [
          {
            id: "lens_1",
            kind: "decision",
            text: "출시는 5월",
            source: "ai",
            assignee_speaker_id: null,
            due_at: null,
            completion_status: "open",
            confidence: "high",
            evidence: [],
          },
        ],
        extraction_status: "done",
      },
    });
  }) as typeof apiClient.get);
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ExportDialog open onOpenChange={onOpenChange} meeting={meeting} />
    </QueryClientProvider>,
  );
  return onOpenChange;
}

const pick = (name: string) =>
  fireEvent.click(screen.getByRole("radio", { name }));
const saveButton = () => screen.getByRole("button", { name: "내보내기" });

/** 누르고, 파일이 만들어질 때까지 기다린다. */
async function save(): Promise<Blob> {
  const before = blobs.length;
  await waitFor(() => expect(saveButton()).toBeEnabled());
  fireEvent.click(saveButton());
  await waitFor(() => expect(blobs).toHaveLength(before + 1));
  await waitFor(() => expect(saveButton()).toBeEnabled());
  return blobs[before];
}

test("요약이 있으면 회의록부터, 없으면 전사부터 고른 채로 연다", () => {
  setup();
  expect(screen.getByRole("radio", { name: "회의록" })).toBeChecked();
  expect(screen.queryByRole("radio", { name: "SRT" })).toBeNull();
  cleanup();

  setup({ ...MEETING, topics: [], segments: [] });
  expect(screen.getByRole("radio", { name: "전사" })).toBeChecked();
  expect(screen.getByRole("radio", { name: "SRT" })).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "시간 기록 포함" })).toBeChecked();
  expect(screen.getByRole("switch", { name: "화자 이름 포함" })).toBeChecked();
});

test("전사를 TXT로 내보낸다", async () => {
  setup();
  pick("전사");
  pick("TXT");
  expect(await (await save()).text()).toBe(
    `${HEADER}[00:12] 박서연: 안녕하세요\n\n[00:20] 홍길동: 시작하죠\n`,
  );
  expect(anchors[0].download).toBe("주간 회의_2026-08-27.txt");
});

test("시간 토글을 끄면 시각 표기 없이 내보낸다", async () => {
  setup();
  pick("전사");
  pick("TXT");
  fireEvent.click(screen.getByRole("switch", { name: "시간 기록 포함" }));
  expect(await (await save()).text()).toBe(
    `${HEADER}박서연: 안녕하세요\n\n홍길동: 시작하죠\n`,
  );
});

test("srt를 고르면 시간 토글이 사라지고 자막 규격으로 내보낸다", async () => {
  setup();
  pick("전사");
  pick("SRT");

  expect(screen.queryByRole("switch", { name: "시간 기록 포함" })).toBeNull();
  expect(screen.getByRole("switch", { name: "화자 이름 포함" })).toBeChecked();
  expect(await (await save()).text()).toBe(
    "1\n00:00:12,000 --> 00:00:14,000\n박서연: 안녕하세요\n\n" +
      "2\n00:00:20,000 --> 00:00:22,000\n홍길동: 시작하죠\n",
  );
  expect(anchors[0].download).toBe("주간 회의_2026-08-27.srt");
});

test("화자 토글은 형식을 바꿔도 유지된다", async () => {
  setup();
  pick("전사");
  fireEvent.click(screen.getByRole("switch", { name: "화자 이름 포함" }));
  pick("SRT");
  expect(await (await save()).text()).toBe(
    "1\n00:00:12,000 --> 00:00:14,000\n안녕하세요\n\n" +
      "2\n00:00:20,000 --> 00:00:22,000\n시작하죠\n",
  );
});

test("내보낸 뒤 objectURL을 반납하고 다이얼로그를 닫는다", async () => {
  const onOpenChange = setup();
  pick("MD");
  await save();
  expect(revoked).toEqual(["blob:1"]);
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

test("발화가 없으면 전사를 내보낼 수 없다", () => {
  setup({ ...MEETING, utterances: [] });
  pick("전사");
  expect(saveButton()).toBeDisabled();
});

test("회의록은 결정까지 담고, 메모는 켤 때만 넣는다", async () => {
  setup();
  pick("MD");
  const first = await (await save()).text();
  expect(anchors[0].download).toBe("주간 회의_2026-08-27_회의록.md");
  expect(first).toContain("## 결정\n\n- 출시는 5월");
  expect(first).not.toContain("예산 확인");

  fireEvent.click(screen.getByRole("switch", { name: "메모 포함" }));
  expect(await (await save()).text()).toContain("## 메모\n\n예산 확인");

  pick("TXT");
  expect(await (await save()).text()).toContain("■ 결정\n\n- 출시는 5월");
});

test("Word 파일은 docx로 저장한다", async () => {
  setup();
  pick("Word");
  const file = await save();
  expect(anchors[0].download).toBe("주간 회의_2026-08-27_회의록.docx");
  // docx는 zip이라 PK로 시작한다.
  expect(new Uint8Array(await file.arrayBuffer()).slice(0, 2)).toEqual(
    new Uint8Array([0x50, 0x4b]),
  );
});

test("PDF는 데스크톱 앱에만 있고, 앱에 HTML을 보내 받은 파일을 저장한다", async () => {
  setup();
  expect(screen.queryByRole("radio", { name: "PDF" })).toBeNull();
  cleanup();

  h.desktopApi = true;
  const fetched = vi.fn().mockResolvedValue(new Response("%PDF-1.4"));
  vi.stubGlobal("fetch", fetched);
  setup();
  expect(screen.getByRole("radio", { name: "PDF" })).toBeChecked();
  expect(await (await save()).text()).toBe("%PDF-1.4");
  expect(anchors[0].download).toBe("주간 회의_2026-08-27_회의록.pdf");
  const [url, init] = fetched.mock.calls[0];
  expect(url).toBe("/__pdf");
  expect(init.method).toBe("POST");
  expect(init.body).toContain("<h2>결정</h2>");
});

test("PDF를 만들지 못하면 창을 닫지 않는다", async () => {
  h.desktopApi = true;
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response("", { status: 500 })),
  );
  const onOpenChange = setup();
  await waitFor(() => expect(saveButton()).toBeEnabled());
  fireEvent.click(saveButton());
  expect(screen.getByRole("button", { name: "만드는 중" })).toBeDisabled();
  await waitFor(() => expect(saveButton()).toBeEnabled());
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(blobs).toHaveLength(0);
});

test("복사는 파일과 같은 내용을 클립보드에 넣는다", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  setup();
  pick("전사");
  pick("TXT");
  fireEvent.click(screen.getByRole("button", { name: "복사" }));
  await waitFor(() =>
    expect(writeText).toHaveBeenCalledWith(
      `${HEADER}[00:12] 박서연: 안녕하세요\n\n[00:20] 홍길동: 시작하죠\n`,
    ),
  );
  expect(anchors).toHaveLength(0);
});

test("Word를 고르고 복사하면 서식도 함께 넣는다", async () => {
  const write = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { ...navigator, clipboard: { write } });
  vi.stubGlobal(
    "ClipboardItem",
    class {
      constructor(readonly parts: Record<string, Blob>) {}
    },
  );
  setup();
  pick("Word");
  const copy = screen.getByRole("button", { name: "복사" });
  await waitFor(() => expect(copy).toBeEnabled());
  fireEvent.click(copy);
  await waitFor(() => expect(write).toHaveBeenCalled());
  const { parts } = write.mock.calls[0][0][0];
  expect(await parts["text/html"].text()).toContain("<h2>결정</h2>");
  expect(await parts["text/plain"].text()).toContain("■ 결정");
});

test("할 일·결정을 못 읽으면 빠진 채로 내보내지 않는다", async () => {
  setup(MEETING, true);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "할 일·결정·약속 내용을 불러오지 못했습니다",
  );
  expect(saveButton()).toBeDisabled();

  fireEvent.click(screen.getByRole("switch", { name: "할 일·결정·약속 포함" }));
  expect(saveButton()).toBeEnabled();
});
