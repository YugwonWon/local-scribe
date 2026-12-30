import * as React from "react";

import { BrandMark } from "@/shared/ui/brand-mark";

import type { JobRun } from "../api/types";
import { tr } from "@/shared/i18n/tr";

function elapsedText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60)
    return tr("{0}시간 {1}분 경과", Math.floor(minutes / 60), minutes % 60);
  return minutes > 0
    ? tr("{0}분 {1}초 경과", minutes, seconds % 60)
    : tr("{0}초 경과", seconds);
}

/** 시작하고 지난 시간. 1초마다 다시 그린다. */
function Elapsed({ since }: { since: string }) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <>{elapsedText(now - new Date(since).getTime())}</>;
}

/**
 * 몇 분씩 걸리는 작업이 살아 있다는 것을 보여 주는 줄 — 움직이는 로고, 퍼센트, 경과 시간.
 * 차례를 기다리는 동안(`waiting`)에는 로고를 움직이지 않는다.
 */
export function WorkingRow({
  label,
  waiting,
  run,
  onCancel,
}: {
  label: string;
  waiting: boolean;
  run: JobRun | null;
  onCancel?: () => void;
}) {
  // 다시 만들기를 누른 직후의 run은 앞 작업의 것이다.
  const current = !waiting && run?.status === "running" ? run : null;
  // 0은 아직 잴 수 없다는 뜻이다(모델을 여는 중).
  const percent = current?.progress || null;
  return (
    <div role="status" aria-busy="true" className="flex items-center gap-3">
      <BrandMark size={30} moving={!waiting} className="shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-3">
          <p className="text-sm text-[color:var(--text-muted)]">{label}</p>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="ml-auto shrink-0 cursor-pointer rounded-xs text-xs font-medium link-mark text-[color:var(--text-link)] outline-none active:translate-y-[0.5px] focus-visible:[box-shadow:var(--focus-ring)]"
            >
              {tr("취소")}
            </button>
          )}
        </div>
        {percent !== null && (
          <div
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="mt-1.5 h-1 overflow-hidden rounded-full bg-[var(--gray-4)]"
          >
            <div
              className="h-full rounded-full bg-[var(--accent-solid)] transition-[width] duration-700"
              style={{ width: `${percent}%` }}
            />
          </div>
        )}
        {current?.started_at && (
          // 화면 읽기 프로그램이 매초 읽지 않게 숨긴다. 퍼센트는 progressbar가 알린다.
          <p
            aria-hidden="true"
            className="mt-1 text-xs text-[color:var(--text-faint)] tabular-nums"
          >
            {percent !== null && `${percent}% · `}
            <Elapsed since={current.started_at} />
          </p>
        )}
      </div>
    </div>
  );
}
