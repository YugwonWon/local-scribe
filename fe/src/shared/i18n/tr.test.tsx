import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  fullDate,
  monthDay,
  monthYear,
  shortDate,
  weekdayNames,
} from "./dates";
import { languageStore } from "./index";
import { tr, trServer, trx } from "./tr";

const speak = (lang: "ko" | "en") => languageStore.bridge.show(lang);

afterEach(() => speak("ko"));

describe("tr", () => {
  it("한국어 화면에는 코드에 적힌 문장이, 영어 화면에는 사전의 문장이 나온다", () => {
    expect(tr("새 회의 기록하기")).toBe("새 회의 기록하기");
    speak("en");
    expect(tr("새 회의 기록하기")).toBe("New meeting");
  });

  it("## 뒤의 구분은 화면에 나오지 않고 영어만 갈라 준다", () => {
    expect(tr("회의록##문서")).toBe("회의록");
    speak("en");
    expect(tr("회의록##문서")).toBe("Minutes");
  });

  it("값을 제자리에 넣고, 1이면 단수로 적는다", () => {
    expect(tr("결정 {0}", 3)).toBe("결정 3");
    speak("en");
    expect(tr("결정 {0}", 1)).toBe("1 decision");
    expect(tr("결정 {0}", 3)).toBe("3 decisions");
  });

  it("화면 요소도 값으로 넣을 수 있다", () => {
    render(<p>{trx("결정 {0}", <b>7</b>)}</p>);
    expect(screen.getByText("7").parentElement).toHaveTextContent("결정 7");
  });
});

describe("trServer", () => {
  const full =
    "디스크 공간이 부족합니다 — 남은 용량 1.0 GB, 필요한 용량 3.0 GB.";

  it("값이 이미 들어간 서버 문구도 옮긴다", () => {
    expect(trServer(full)).toBe(full);
    speak("en");
    expect(trServer(full)).toBe(
      "Not enough disk space — 1.0 GB available, 3.0 GB needed.",
    );
    expect(trServer("이미 종료된 작업입니다.")).not.toMatch(/[가-힣]/);
  });

  it("모르는 문구는 그대로 둔다", () => {
    speak("en");
    expect(trServer("Request failed (503)")).toBe("Request failed (503)");
  });
});

describe("날짜", () => {
  const day = new Date(2026, 11, 30);

  it("화면 언어에 맞게 적는다", () => {
    expect([
      monthDay(12, 30),
      fullDate(day),
      monthYear(day),
      shortDate(day),
    ]).toEqual(["12월 30일", "2026년 12월 30일", "2026년 12월", "2026.12.30"]);
    speak("en");
    expect([
      monthDay(12, 30),
      fullDate(day),
      monthYear(day),
      shortDate(day),
    ]).toEqual(["Dec 30", "Dec 30, 2026", "December 2026", "Dec 30, 2026"]);
    expect(weekdayNames()).toEqual([
      "Sun",
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
    ]);
  });
});
