import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InsightPane } from "./insight-pane";
import type { LensEntry, LensKind, Meeting } from "../model/types";

// vitest는 globals 없이 돌므로 RTL 자동 cleanup이 걸리지 않는다 — 명시 등록.
afterEach(cleanup);

function meeting(over: Partial<Meeting> = {}): Meeting {
  return {
    id: "mtg_1",
    title: "기획 회의",
    date: "2026-08-11",
    dur: "10:00",
    timeRange: "10:00–10:10",
    files: [],
    tags: [],
    tagSuggestions: [],
    expectedParticipants: [],
    folderId: null,
    attendees: [1],
    unverified: [],
    fav: false,
    tracks: [],
    utterances: [],
    topics: [],
    segments: [],
    overview: "",
    speakerPoints: [],
    openIssues: [],
    summaryStatus: "done",
    summaryError: null,
    error: null,
    captureError: null,
    status: "done",
    recordedAtIso: "2026-08-11T10:00:00.000Z",
    audioUrl: "",
    totalSeconds: 600,
    speakers: {
      1: { id: "spk_1", name: "박서연", role: "PM", spk: 1, tint: 1 },
    },
    clusters: [],
    ...over,
  };
}

const NO_LENSES: Partial<Record<LensKind, LensEntry[]>> = {};

function renderPane(
  props: Partial<React.ComponentProps<typeof InsightPane>> = {},
) {
  const merged = {
    meeting: meeting(),
    lenses: NO_LENSES,
    tab: "summary",
    onTab: vi.fn(),
    done: {},
    onToggle: vi.fn(),
    onOpenLens: vi.fn(),
    onDismiss: vi.fn(),
    onJumpSegment: vi.fn(),
    onRegenerateSummary: vi.fn(),
    summaryModel: undefined,
    onSummaryModelChange: vi.fn(),
    regenerating: false,
    summaryRun: null,
    lensRun: null,
    // 기본은 "이 버전에서 추출을 이미 돌렸고 끝났다" — 대부분의 케이스가
    // 렌즈 실행 안내와 무관하므로 그 블록이 끼어들지 않게 한다.
    lensExtractionStatus: "done" as const,
    onExtractLenses: vi.fn(),
    extracting: false,
    onCancelSummary: vi.fn(),
    onCancelLenses: vi.fn(),
    onRenameSpeaker: vi.fn(),
    onReassignSpeaker: vi.fn(),
    ...props,
  };
  render(<InsightPane {...merged} />);
  return merged;
}

describe("InsightPane", () => {
  it("탭은 요약·메모 두 개다 — 파일 탭은 전사 헤더 메타로 옮겼다", () => {
    renderPane();
    expect(screen.getByRole("tab", { name: "요약" })).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "참석자" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /파일/ })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "메모" })).toBeInTheDocument();
  });

  it("참석자를 누르면 이름 바꾸기와 다른 화자로 바꾸기를 고를 수 있다", () => {
    const props = renderPane();
    const open = () =>
      fireEvent.keyDown(
        screen.getByRole("button", { name: "박서연 화자 고치기" }),
        { key: "Enter" },
      );
    open();
    fireEvent.click(screen.getByRole("menuitem", { name: "이름 바꾸기" }));
    expect(props.onRenameSpeaker).toHaveBeenCalledWith("spk_1");
    open();
    fireEvent.click(
      screen.getByRole("menuitem", { name: "다른 화자로 바꾸기" }),
    );
    expect(props.onReassignSpeaker).toHaveBeenCalledWith("spk_1");
  });

  it("등록되지 않은 참석자에는 고치기 메뉴가 없다 — 화자 확인 배너가 맡는다", () => {
    renderPane({
      meeting: meeting({
        speakers: {
          1: { id: null, name: "화자 1", role: "", spk: 1, tint: 1 },
        },
      }),
    });
    expect(screen.getByText("화자 1")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /화자 고치기/ }),
    ).not.toBeInTheDocument();
  });

  it("전체 요약에서 단락으로 좁혀 간다 — 핵심 요약, 정해진 것, 발언자별 의견, 남은 쟁점, 단락 순이다", () => {
    const entry = (id: string, text: string): LensEntry => ({
      id,
      text,
      source: "ai",
      ev: "utt_1",
      done: false,
    });
    renderPane({
      meeting: meeting({
        overview: "출시일을 1월 20일로 정했습니다.",
        speakerPoints: [{ spk: 1, points: ["성능 시험을 먼저 하자고 제안함"] }],
        openIssues: ["홍보 예산을 정하지 못함"],
        topics: ["예약 관리"],
        segments: [
          {
            id: "seg_1",
            t: "00:00",
            title: "킥오프",
            bullets: ["범위를 정함"],
            startUtteranceId: "utt_1",
          },
        ],
      }),
      lenses: {
        action: [entry("l1", "초안 작성")],
        decision: [entry("l2", "1월 20일 출시")],
      },
    });
    const order = [
      "핵심 요약",
      "출시일을 1월 20일로 정했습니다.",
      "결정",
      "할 일",
      "발언자별 의견",
      "성능 시험을 먼저 하자고 제안함",
      "남은 쟁점",
      "홍보 예산을 정하지 못함",
      "단락별 요약",
      "범위를 정함",
      "주요 주제",
      "참석자",
    ].map((t) => screen.getByText(t));
    for (let i = 1; i < order.length; i++)
      expect(
        order[i - 1].compareDocumentPosition(order[i]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
  });

  it("뽑힌 것이 없는 항목은 제목도 그리지 않는다", () => {
    renderPane();
    for (const title of ["핵심 요약", "발언자별 의견", "남은 쟁점"])
      expect(screen.queryByText(title)).not.toBeInTheDocument();
  });

  it("주요 주제를 불릿 목록으로 보여준다", () => {
    renderPane({
      meeting: meeting({ topics: ["파이프라인 실행 순서", "예약 관리"] }),
    });
    expect(screen.getByText("파이프라인 실행 순서")).toBeInTheDocument();
    expect(screen.getByText("예약 관리")).toBeInTheDocument();
  });

  it("약속도 회의 안에서 보여주고, 항목을 누르면 근거 발언으로 점프한다", () => {
    const entry = (id: string, text: string, ev: string): LensEntry => ({
      id,
      text,
      source: "ai",
      ev,
      done: false,
    });
    const { onJumpSegment, onOpenLens } = renderPane({
      lenses: {
        decision: [entry("d1", "베타는 다음 주에 연다", "u_7")],
        promise: [entry("p1", "금요일까지 초안을 보낸다", "u_9")],
      },
    });
    expect(screen.getByText("결정")).toBeInTheDocument();
    expect(screen.getByText("약속")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "금요일까지 초안을 보낸다" }),
    );
    expect(onJumpSegment).toHaveBeenCalledWith("u_9");
    fireEvent.click(screen.getAllByRole("button", { name: "모두 보기" })[1]);
    expect(onOpenLens).toHaveBeenCalledWith("promise");
  });

  it("결정에 말한 사람·확신도를 보여 주고 '결정 아님'으로 한 번에 치운다", () => {
    const { onDismiss } = renderPane({
      lenses: {
        decision: [
          {
            id: "d1",
            text: "말이 많으면 손해인가",
            source: "ai",
            ev: "u_3",
            speaker: 1,
            confidence: "medium",
            done: false,
          },
        ],
      },
    });
    expect(screen.getByText("박서연의 발언")).toBeInTheDocument();
    expect(screen.getByText("확신 보통")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "결정 아님: 말이 많으면 손해인가" }),
    );
    expect(onDismiss).toHaveBeenCalledWith("d1");
  });

  it("할 일의 담당자와 기한은 글 아래에 두고, 담당자가 스스로 한 말이면 이름을 되풀이하지 않는다", () => {
    const todo = (id: string, text: string, rest: object) => ({
      id,
      text,
      source: "ai" as const,
      ev: "u_3",
      confidence: "high" as const,
      done: false,
      ...rest,
    });
    renderPane({
      lenses: {
        action: [
          todo("a1", "보고서를 보낸다", {
            who: 1,
            speaker: 1,
            due: "2027-01-08",
          }),
          todo("a2", "담당 없이 기한만 있다", {
            speaker: 1,
            due: "2027-01-20",
          }),
        ],
      },
    });
    const own = screen.getByRole("button", {
      name: "보고서를 보낸다",
    }).parentElement!;
    expect(within(own).getByText("박서연")).toBeInTheDocument();
    expect(within(own).getByText("2027-01-08까지")).toBeInTheDocument();
    expect(within(own).queryByText("박서연의 발언")).toBeNull();
    const nobody = screen.getByRole("button", {
      name: "담당 없이 기한만 있다",
    }).parentElement!;
    expect(within(nobody).getByText("2027-01-20까지")).toBeInTheDocument();
    expect(within(nobody).getByText("박서연의 발언")).toBeInTheDocument();
  });

  it("약속에는 담당자와 기한을, 결정에는 말한 사람만 보여 준다", () => {
    const entry = (id: string, text: string) => ({
      id,
      text,
      source: "ai" as const,
      ev: "u_3",
      done: false,
      who: 1,
      speaker: 1,
      due: "2027-01-08",
    });
    renderPane({
      lenses: {
        promise: [entry("p1", "초안을 보낸다")],
        decision: [entry("d1", "출시일을 정한다")],
      },
    });
    const line = (name: string) =>
      within(screen.getByRole("button", { name }).parentElement!);
    expect(line("초안을 보낸다").getByText("박서연")).toBeInTheDocument();
    expect(
      line("초안을 보낸다").getByText("2027-01-08까지"),
    ).toBeInTheDocument();
    expect(
      line("출시일을 정한다").getByText("박서연의 발언"),
    ).toBeInTheDocument();
    expect(line("출시일을 정한다").queryByText(/2027-01-08/)).toBeNull();
  });

  it("결과가 없는 결정 블록은 렌더하지 않는다", () => {
    renderPane();
    expect(screen.queryByText("결정")).not.toBeInTheDocument();
  });

  it("렌즈가 있으면 할 일과 결정 블록을 채운다", () => {
    renderPane({
      lenses: {
        action: [
          {
            id: "l1",
            text: "실행 로그 작성",
            source: "ai",
            ev: "utt_1",
            done: false,
          },
        ],
        decision: [
          {
            id: "l2",
            text: "v2로 한정",
            source: "ai",
            ev: "utt_2",
            done: false,
          },
        ],
      },
    });
    expect(screen.getByText("실행 로그 작성")).toBeInTheDocument();
    expect(screen.getByText("v2로 한정")).toBeInTheDocument();
  });

  it("단락은 펼친 채로 시작하고, 하나씩 또는 한꺼번에 접고 펼 수 있다", () => {
    const segment = (id: string, title: string, bullet: string) => ({
      id,
      startUtteranceId: id,
      t: "01:07",
      title,
      bullets: [bullet],
    });
    renderPane({
      meeting: meeting({
        segments: [
          segment("utt_1", "티켓 등록 수정", "공유를 해드릴 것임"),
          segment("utt_5", "배포 일정", "금요일에 배포함"),
        ],
      }),
    });
    const click = (name: string | RegExp) =>
      fireEvent.click(screen.getByRole("button", { name }));
    const shown = () =>
      ["공유를 해드릴 것임", "금요일에 배포함"].map(
        (t) => screen.queryByText(t) !== null,
      );
    expect(shown()).toEqual([true, true]);
    click(/티켓 등록 수정/);
    expect(shown()).toEqual([false, true]);
    click("모두 접기");
    expect(shown()).toEqual([false, false]);
    click("모두 펼치기");
    expect(shown()).toEqual([true, true]);
  });

  it("단락의 시각을 누르면 접지 않고 점프한다", () => {
    const props = renderPane({
      meeting: meeting({
        segments: [
          {
            id: "utt_1",
            startUtteranceId: "utt_1",
            t: "01:07",
            title: "티켓 등록 수정",
            bullets: ["공유를 해드릴 것임"],
          },
        ],
      }),
    });
    fireEvent.click(screen.getByRole("button", { name: "01:07로 이동" }));
    expect(props.onJumpSegment).toHaveBeenCalledWith("utt_1");
    expect(screen.getByText("공유를 해드릴 것임")).toBeInTheDocument();
  });

  it("요약 생성 중이면 진행 상태를 알린다", () => {
    renderPane({
      meeting: meeting({ summaryStatus: "running", topics: [], segments: [] }),
    });
    const status = screen.getByRole("status");
    expect(
      within(status).getByText("요약을 만들고 있습니다"),
    ).toBeInTheDocument();
  });

  it("요약 생성 중이면 퍼센트와 경과 시간을 보여주고 시간이 흐른다", () => {
    vi.useFakeTimers({ now: new Date("2026-12-29T13:00:00+09:00") });
    try {
      renderPane({
        meeting: meeting({
          summaryStatus: "running",
          topics: [],
          segments: [],
        }),
        summaryRun: {
          status: "running",
          progress: 42,
          started_at: "2026-12-29T12:56:40+09:00",
        },
      });
      const status = screen.getByRole("status");
      expect(status).toHaveTextContent("42% · 3분 20초 경과");
      expect(within(status).getByRole("progressbar")).toHaveAttribute(
        "aria-valuenow",
        "42",
      );
      expect(status.querySelector(".brand-mark-moving")).not.toBeNull();
      act(() => vi.advanceTimersByTime(5000));
      expect(status).toHaveTextContent("3분 25초 경과");
    } finally {
      vi.useRealTimers();
    }
  });

  it("아직 잴 수 없으면 경과 시간만 보여준다", () => {
    renderPane({
      meeting: meeting({ summaryStatus: "running", topics: [], segments: [] }),
      summaryRun: {
        status: "running",
        progress: 0,
        started_at: new Date().toISOString(),
      },
    });
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("0초 경과");
    expect(status).not.toHaveTextContent("%");
    expect(within(status).queryByRole("progressbar")).toBeNull();
  });

  it("요약이 차례를 기다리는 동안에는 로고를 움직이지 않는다", () => {
    renderPane({
      meeting: meeting({ summaryStatus: "queued", topics: [], segments: [] }),
      // 다시 만들기를 누른 직후에는 앞 작업의 값이 남아 있다
      summaryRun: {
        status: "done",
        progress: 100,
        started_at: "2026-12-29T03:00:00Z",
      },
    });
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("요약을 만들 차례를 기다리고 있습니다");
    expect(status).not.toHaveTextContent("경과");
    expect(status.querySelector(".brand-mark-moving")).toBeNull();
  });

  it("요약 생성 중이면 취소할 수 있다", () => {
    const props = renderPane({
      meeting: meeting({ summaryStatus: "running", topics: [], segments: [] }),
    });
    fireEvent.click(
      within(screen.getByRole("status")).getByRole("button", { name: "취소" }),
    );
    expect(props.onCancelSummary).toHaveBeenCalled();
  });

  it("요청 응답 전(regenerating)에는 취소 버튼이 없다 — 아직 잡이 없어 409다", () => {
    renderPane({
      meeting: meeting({ summaryStatus: "done", topics: [], segments: [] }),
      regenerating: true,
    });
    expect(
      within(screen.getByRole("status")).queryByRole("button", {
        name: "취소",
      }),
    ).not.toBeInTheDocument();
  });

  it("요약을 취소했으면 실패가 아니라 취소 문구를 보여준다", () => {
    renderPane({
      meeting: meeting({
        summaryStatus: "failed",
        summaryError: { code: "cancelled", message: "cancelled by operator" },
      }),
    });
    expect(screen.getByRole("alert")).toHaveTextContent("요약을 취소했습니다");
    expect(
      screen.getByRole("button", { name: "요약 다시 만들기" }),
    ).toBeInTheDocument();
  });

  it("요약이 실패하면 재생성 버튼을 누를 수 있다", () => {
    const props = renderPane({ meeting: meeting({ summaryStatus: "failed" }) });
    fireEvent.click(screen.getByRole("button", { name: "요약 다시 만들기" }));
    expect(props.onRegenerateSummary).toHaveBeenCalled();
  });

  it("요약 실패 사유가 있으면 함께 보여준다", () => {
    // 상태 엔드포인트가 flat string이던 시절엔 실을 자리가 없던 값이다
    renderPane({
      meeting: meeting({
        summaryStatus: "failed",
        summaryError: { code: "llm_request_failed", message: "timed out" },
      }),
    });
    expect(screen.getByText("timed out")).toBeInTheDocument();
  });

  it("사유 없는 요약 실패는 실패 문구만 보여준다", () => {
    renderPane({ meeting: meeting({ summaryStatus: "failed" }) });
    expect(screen.getByText("요약을 만들지 못했습니다.")).toBeInTheDocument();
  });

  it("요약이 한 번도 없던 회의는 만들기 버튼을 준다", () => {
    const props = renderPane({ meeting: meeting({ summaryStatus: null }) });
    fireEvent.click(screen.getByRole("button", { name: "요약 만들기" }));
    expect(props.onRegenerateSummary).toHaveBeenCalled();
  });

  it("회의 처리가 끝나지 않았으면 요약 만들기 버튼 대신 안내만 보여준다", () => {
    renderPane({
      meeting: meeting({ status: "processing", summaryStatus: null }),
    });
    expect(
      screen.getByText("회의 처리가 끝난 뒤 요약을 만들 수 있습니다."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "요약 만들기" }),
    ).not.toBeInTheDocument();
  });

  it("회의 처리가 끝나지 않았으면 이전에 실패한 요약이 있어도 다시 만들기 버튼을 주지 않는다", () => {
    renderPane({
      meeting: meeting({ status: "uploaded", summaryStatus: "failed" }),
    });
    expect(
      screen.queryByRole("button", { name: "요약 다시 만들기" }),
    ).not.toBeInTheDocument();
  });

  it("추출을 미뤄둔 회의(status null)는 지금 찾기 버튼을 준다", () => {
    const props = renderPane({ lensExtractionStatus: null });
    expect(
      screen.getByText("아직 할 일과 결정을 찾지 않았습니다."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "지금 찾기" }));
    expect(props.onExtractLenses).toHaveBeenCalled();
  });

  it("추출이 실패하면 다시 찾기 버튼을 준다", () => {
    const props = renderPane({ lensExtractionStatus: "failed" });
    fireEvent.click(screen.getByRole("button", { name: "다시 찾기" }));
    expect(props.onExtractLenses).toHaveBeenCalled();
  });

  it("요약을 만드는 동안 할 일 찾기는 기다린다고 알린다", () => {
    renderPane({
      meeting: meeting({ summaryStatus: "running", topics: [], segments: [] }),
      lensExtractionStatus: "queued",
    });
    expect(
      screen.getByText("요약이 끝나면 할 일과 결정을 찾습니다"),
    ).toBeInTheDocument();
  });

  it("추출이 시작되면 퍼센트와 경과 시간을 보여준다", () => {
    renderPane({
      // 회의 렌즈 응답은 5초마다, 진행 상태는 2초마다 온다 — 먼저 온 쪽을 따른다
      lensExtractionStatus: "queued",
      lensRun: {
        status: "running",
        progress: 7,
        started_at: new Date(Date.now() - 65_000).toISOString(),
      },
    });
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("할 일과 결정을 찾고 있습니다");
    expect(status).toHaveTextContent("7% · 1분 5초 경과");
  });

  it("추출이 도는 동안에는 버튼 대신 진행 상태만 보여준다", () => {
    renderPane({ lensExtractionStatus: "queued" });
    expect(screen.getByRole("status")).toHaveTextContent(
      "할 일과 결정을 찾을 차례를 기다리고 있습니다",
    );
    expect(
      screen.queryByRole("button", { name: "지금 찾기" }),
    ).not.toBeInTheDocument();
  });

  it("추출이 도는 동안 취소할 수 있다", () => {
    const props = renderPane({ lensExtractionStatus: "running" });
    fireEvent.click(
      within(screen.getByRole("status")).getByRole("button", { name: "취소" }),
    );
    expect(props.onCancelLenses).toHaveBeenCalled();
  });

  it("눌러서 요청이 날아가는 동안에도 진행 상태로 바뀐다 (응답 전 중복 클릭 방지)", () => {
    renderPane({ lensExtractionStatus: null, extracting: true });
    expect(screen.getByRole("status")).toHaveTextContent(
      "할 일과 결정을 찾고 있습니다",
    );
    // 잡이 아직 없어 취소는 409다 — 서버 상태가 queued/running일 때만 취소를 준다.
    expect(
      within(screen.getByRole("status")).queryByRole("button", {
        name: "취소",
      }),
    ).toBeNull();
  });

  it("실패한 추출을 다시 거는 동안(응답 전)에도 취소는 없다", () => {
    renderPane({ lensExtractionStatus: "failed", extracting: true });
    expect(screen.getByRole("status")).toHaveTextContent(
      "할 일과 결정을 찾고 있습니다",
    );
    expect(
      within(screen.getByRole("status")).queryByRole("button", {
        name: "취소",
      }),
    ).toBeNull();
  });

  it("추출이 끝난 회의는 0건이어도 렌즈 안내를 띄우지 않는다", () => {
    renderPane({ lensExtractionStatus: "done" });
    expect(
      screen.queryByText("아직 할 일과 결정을 찾지 않았습니다."),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "지금 찾기" }),
    ).not.toBeInTheDocument();
  });

  it("회의 처리가 끝나지 않았으면 렌즈 실행 버튼도 주지 않는다", () => {
    renderPane({
      meeting: meeting({ status: "processing" }),
      lensExtractionStatus: null,
    });
    expect(
      screen.queryByRole("button", { name: "지금 찾기" }),
    ).not.toBeInTheDocument();
  });

  it("할 일 체크박스는 서버 완료 상태로 시작하고, 누르면 반대 값으로 토글을 요청한다", () => {
    const props = renderPane({
      lenses: {
        action: [
          {
            id: "l1",
            text: "실행 로그 작성",
            source: "ai",
            ev: "utt_1",
            done: false,
          },
        ],
      },
    });
    const checkbox = screen.getByRole("checkbox", {
      name: "완료: 실행 로그 작성",
    }) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox);
    expect(props.onToggle).toHaveBeenCalledWith("l1", true);
  });

  it("완료된 할 일은 체크된 채로 시작하고, 누르면 열림으로 되돌리도록 요청한다", () => {
    const props = renderPane({
      lenses: {
        action: [
          {
            id: "l1",
            text: "실행 로그 작성",
            source: "ai",
            ev: "utt_1",
            done: true,
          },
        ],
      },
    });
    const checkbox = screen.getByRole("checkbox", {
      name: "완료: 실행 로그 작성",
    }) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    fireEvent.click(checkbox);
    expect(props.onToggle).toHaveBeenCalledWith("l1", false);
  });

  it("요약 탭에서 모델을 고르면 콜백이 불린다", async () => {
    const onSummaryModelChange = vi.fn();
    renderPane({
      tab: "summary",
      summaryModel: "mlx-community/Qwen3.5-9B-8bit",
      onSummaryModelChange,
    });
    // Radix Select는 jsdom에서 pointer 이벤트를 못 받아 mousedown으로 열리지
    // 않는다. 트리거에 포커스 후 ArrowDown(키보드)으로 열고 옵션을 클릭한다.
    const trigger = screen.getByLabelText("언어 모델");
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: /27B/ }));
    expect(onSummaryModelChange).toHaveBeenCalledWith(
      "mlx-community/Qwen3.5-27B-8bit",
    );
  });

  it("요약 생성 중에는 할 일 블록이 그대로 남는다", () => {
    renderPane({
      meeting: meeting({ summaryStatus: "running" }),
      lenses: {
        action: [
          {
            id: "l1",
            text: "실행 로그 작성",
            source: "ai",
            ev: "utt_1",
            done: false,
          },
        ],
      },
    });
    expect(screen.getByText("실행 로그 작성")).toBeInTheDocument();
  });
});
