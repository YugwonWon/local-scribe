import type { MessageBoxOptions } from "electron";
import { CHECK_TIMEOUT_MS, DEFAULT_RATE_LIMIT_WAIT_MS, type CheckResult } from "./release-check";
import { text, tr } from "../i18n/tr";

/**
 * 새 버전 알림의 대화상자 옵션과 문구. 띄우는 것은 main.ts다.
 *
 * `cancelId`가 없으면 Electron이 라벨로 취소 버튼을 추정하는데 한국어 라벨은 인식되지
 * 않아 Escape가 0번(다운로드 페이지 열기)을 고를 수 있다.
 */
export type NewerChoice = "open" | "later" | "skip";

export const NEWER_BUTTONS = [text("다운로드 페이지 열기"), text("나중에"), text("이 버전 건너뛰기")] as const;

export function newerDialogOptions(current: string, latest: string): MessageBoxOptions {
  return {
    type: "info",
    message: tr("새 버전 {0}을 사용할 수 있습니다", latest),
    detail: tr("지금 사용 중인 버전은 {0}입니다. 다운로드 페이지에서 dmg 파일을 받아 설치해 주세요. 회의록은 그대로 유지됩니다.", current),
    buttons: NEWER_BUTTONS.map((b) => tr(b)),
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
}

export function newerChoice(response: number): NewerChoice {
  if (response === 0) return "open";
  if (response === 2) return "skip";
  return "later";
}

export function currentDialogOptions(current: string): MessageBoxOptions {
  return { type: "info", message: tr("최신 버전을 사용하고 있습니다"), detail: `LocalScribe ${current}`, buttons: [tr("확인")] };
}

export function failedDialogOptions(detail: string): MessageBoxOptions {
  return {
    type: "warning",
    message: tr("업데이트를 확인하지 못했습니다"),
    detail: tr("{0} 잠시 후 다시 시도해 주세요.", detail),
    buttons: [tr("확인")],
  };
}

export function failureMessage(r: Extract<CheckResult, { kind: "failed" }>): string {
  switch (r.reason) {
    case "offline":
      return tr("인터넷에 연결되어 있지 않은 것 같습니다.");
    case "timeout":
      return tr("GitHub이 {0}초 안에 응답하지 않았습니다.", CHECK_TIMEOUT_MS / 1000);
    case "rate_limited": {
      const minutes = Math.max(1, Math.ceil((r.retryAfterMs ?? DEFAULT_RATE_LIMIT_WAIT_MS) / 60_000));
      return tr("확인 요청이 너무 많았습니다. {0}분 뒤에 다시 시도할 수 있습니다.", minutes);
    }
    case "http":
      return tr("GitHub에서 오류가 발생했습니다 ({0}).", r.detail);
    case "malformed":
      return tr("GitHub의 응답을 읽지 못했습니다.");
    case "no_release":
      return tr("받을 수 있는 버전을 찾지 못했습니다.");
  }
}
