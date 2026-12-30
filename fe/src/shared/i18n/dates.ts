import { languageStore } from "./index";

/** 화면 언어에 맞는 날짜 표기. */
const korean = () => languageStore.getSnapshot() === "ko";
const intl = (d: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(korean() ? "ko-KR" : "en-US", options).format(d);
const pad2 = (n: number) => String(n).padStart(2, "0");

/** 12월 30일 · Dec 30 */
export function monthDay(month: number, day: number): string {
  if (korean()) return `${month}월 ${day}일`;
  return `${intl(new Date(2000, month - 1, 1), { month: "short" })} ${day}`;
}

/** 2026년 12월 30일 · Dec 30, 2026 */
export const fullDate = (d: Date) =>
  intl(d, {
    year: "numeric",
    month: korean() ? "long" : "short",
    day: "numeric",
  });

/** 2026년 12월 · December 2026 */
export const monthYear = (d: Date) =>
  intl(d, { year: "numeric", month: "long" });

/** 2026.12.30 · Dec 30, 2026 */
export const shortDate = (d: Date) =>
  korean()
    ? `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())}`
    : fullDate(d);

/** 수 · Wed */
export const weekday = (d: Date) => intl(d, { weekday: "short" });

/** 일요일부터 토요일까지. 2023-01-01이 일요일이다. */
export const weekdayNames = () =>
  Array.from({ length: 7 }, (_, i) => weekday(new Date(2023, 0, 1 + i)));
