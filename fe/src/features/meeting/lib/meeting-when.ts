import { fullDate, monthDay } from "@/shared/i18n/dates";
import { tr } from "@/shared/i18n/tr";

const pad2 = (n: number) => String(n).padStart(2, "0");

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

export function meetingWhenLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (sameDay(d, now)) return tr("오늘 {0}", time);
  const yesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1,
  );
  if (sameDay(d, yesterday)) return tr("어제 {0}", time);
  return d.getFullYear() === now.getFullYear()
    ? monthDay(d.getMonth() + 1, d.getDate())
    : fullDate(d);
}

/** 시간대를 타지 않도록 Date로 파싱하지 않는다. */
export function dueDateLabel(ymd: string): string {
  const [, m, d] = ymd.split("-").map(Number);
  if (!m || !d) return ymd;
  return monthDay(m, d);
}
