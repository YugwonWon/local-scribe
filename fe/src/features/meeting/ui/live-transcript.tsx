import * as React from "react";

import { cn } from "@/shared/lib/utils";

import type { LiveUtterance } from "../model/types";
import { Icon } from "./icons";
import { tr, trx } from "@/shared/i18n/tr";

/**
 * 라이브 화자는 전부 추정이다. readOnly는 전사가 아직(uploaded/processing) 또는
 * 끝내(failed) 없는 회의의 보존된 미리보기.
 */

const FOLLOW_SLACK_PX = 40;

type LiveTranscriptProps = {
  items: LiveUtterance[];
  readOnly?: boolean;
  className?: string;
};

export function LiveTranscript({
  items,
  readOnly = false,
  className,
}: LiveTranscriptProps) {
  const logRef = React.useRef<HTMLDivElement>(null);
  const [follow, setFollow] = React.useState(true);

  const scrollToBottom = React.useCallback(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  React.useEffect(() => {
    if (follow) scrollToBottom();
  }, [items.length, follow, scrollToBottom]);

  const onScroll = () => {
    const el = logRef.current;
    if (!el) return;
    const atBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight <= FOLLOW_SLACK_PX;
    setFollow(atBottom);
  };

  return (
    <div
      className={cn(
        "relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--surface-card)]",
        className,
      )}
    >
      {items.length > 0 ? (
        <p className="shrink-0 px-8 pt-4 text-xs text-[color:var(--text-muted)]">
          {readOnly
            ? tr(
                "녹음하면서 작성한 임시본입니다. 처리가 끝나면 녹음 전체를 다시 전사한 내용으로 바뀝니다.",
              )
            : tr(
                "녹음하면서 작성한 임시본입니다. 종료하면 녹음 전체를 처음부터 다시 전사합니다.",
              )}
        </p>
      ) : null}
      <div
        ref={logRef}
        role="log"
        aria-label={readOnly ? tr("녹음 미리보기") : tr("실시간 전사")}
        aria-live="off"
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto px-8 pt-4 pb-6"
      >
        {items.length === 0 ? (
          <p className="pt-10 text-center text-sm text-[color:var(--text-muted)]">
            {readOnly
              ? tr("저장된 발화가 없습니다")
              : tr("첫 발화를 기다리고 있습니다")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {items.map((u) => (
              <li key={u.id} className="flex gap-3 text-read leading-relaxed">
                <span className="w-12 shrink-0 pt-px font-mono text-xs text-[color:var(--text-faint)]">
                  {u.t}
                </span>
                <span className="w-32 shrink-0 truncate text-sm text-[color:var(--text-muted)]">
                  {u.speakerName ?? tr("화자 ?")}
                  {u.similarity != null ? (
                    <span className="ml-1 text-xs text-[color:var(--text-faint)]">
                      {trx("추정 {0}%", Math.round(u.similarity * 100))}
                    </span>
                  ) : null}
                </span>
                <span className="min-w-0 flex-1 text-foreground">{u.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!follow && !readOnly ? (
        <button
          type="button"
          aria-label={tr("자동 따라가기")}
          onClick={() => {
            setFollow(true);
            scrollToBottom();
          }}
          className="absolute bottom-4 left-1/2 inline-flex -translate-x-1/2 cursor-pointer items-center gap-1 rounded-sm border border-border bg-card px-3 py-1 text-xs font-medium text-foreground shadow-none outline-none hover:bg-[var(--gray-2)] focus-visible:[box-shadow:var(--focus-ring)]"
        >
          <Icon name="chevDown" size={13} /> {tr("자동 따라가기")}
        </button>
      ) : null}
    </div>
  );
}
