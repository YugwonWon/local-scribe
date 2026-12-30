import * as React from "react";

import { cn } from "@/shared/lib/utils";
import { Checkbox } from "@/shared/ui/checkbox";
import { tr, trx } from "@/shared/i18n/tr";

function JumpIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 3.5h6.5V10" />
      <path d="M12.5 3.5L4 12" />
    </svg>
  );
}

type LensSource = "ai" | "user" | "edited" | "hint";

const SRC_LABEL: Record<LensSource, string> = {
  ai: tr("AI 추출"),
  user: tr("직접 추가"),
  edited: tr("수정됨"),
  hint: tr("확인 필요"),
};

const SRC_CLASS: Record<LensSource, string> = {
  ai: "bg-[var(--gray-3)] text-[color:var(--text-secondary)]",
  user: "border border-border bg-[var(--gray-2)] text-[color:var(--text-secondary)]",
  edited: "bg-[var(--gray-2)] text-[color:var(--text-secondary)]",
  hint: "bg-[var(--amber-bg)] text-[color:var(--amber-text)]",
};

type LensItemProps = Omit<React.ComponentProps<"div">, "children"> & {
  children?: React.ReactNode;
  source?: LensSource;
  checkable?: boolean;
  done?: boolean;
  onToggle?: () => void;
  assignee?: React.ReactNode;
  assigneeSpeaker?: number;
  /** 기한("2027-01-08"). */
  due?: string;
  evidence?: React.ReactNode;
  onJump?: () => void;
  /** 근거 발화를 말한 사람(담당자와 다를 수 있다). */
  speaker?: React.ReactNode;
  /** 추출 모델의 확신도 — 막지 않는 힌트. */
  confidence?: "high" | "medium" | "low" | null;
  onDismiss?: () => void;
  dismissLabel?: string;
};

const CONFIDENCE_LABEL = {
  high: tr("확신 높음"),
  medium: tr("확신 보통"),
  low: tr("확신 낮음"),
} as const;

function LensItem({
  className,
  children,
  source = "ai",
  checkable = false,
  done = false,
  onToggle,
  assignee,
  assigneeSpeaker,
  due,
  evidence,
  onJump,
  speaker,
  confidence,
  onDismiss,
  dismissLabel = tr("제외"),
  ...rest
}: LensItemProps) {
  const k =
    assigneeSpeaker != null ? ((Number(assigneeSpeaker) - 1) % 8) + 1 : null;
  const whoStyle = k
    ? ({
        "--_wt": `var(--spk-${k}-text)`,
        "--_wbg": `var(--spk-${k}-bg)`,
        "--_wd": `var(--spk-${k}-solid)`,
      } as React.CSSProperties)
    : undefined;

  return (
    <div
      className={cn(
        "flex gap-2.5 rounded-sm border border-[color:var(--border-subtle)] bg-card px-3 py-[11px] transition-[border-color] duration-[80ms] hover:border-border",
        className,
      )}
      {...rest}
    >
      {checkable && (
        <span className="mt-px">
          <Checkbox
            aria-label={
              typeof children === "string"
                ? tr("완료: {0}", children)
                : tr("완료")
            }
            checked={done}
            onChange={onToggle ? () => onToggle() : undefined}
          />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-[7px]">
        <div
          className={cn(
            "text-base leading-normal text-pretty text-foreground",
            done &&
              "text-[color:var(--text-muted)] line-through decoration-[color:var(--border-strong)]",
          )}
        >
          {children}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 text-2xs font-medium",
              SRC_CLASS[source],
            )}
          >
            {SRC_LABEL[source] ?? source}
          </span>
          {assignee && (
            <span
              className="inline-flex items-center gap-[5px] rounded-xs bg-[var(--_wbg,var(--gray-2))] px-1.5 py-0.5 text-2xs font-medium text-[color:var(--_wt,var(--text-secondary))]"
              style={whoStyle}
            >
              {k && (
                <span className="size-1.5 rounded-full bg-[var(--_wd,currentColor)]" />
              )}
              {assignee}
            </span>
          )}
          {due && (
            <span className="text-2xs text-[color:var(--text-secondary)]">
              {trx("{0}까지", due)}
            </span>
          )}
          {evidence ? (
            <button
              type="button"
              onClick={onJump}
              className="inline-flex items-center gap-1 rounded-xs px-1 py-0.5 text-2xs font-medium text-[color:var(--text-link)] outline-none transition-colors hover:bg-[var(--accent-1)] focus-visible:[box-shadow:var(--focus-ring)] [&_svg]:size-[11px]"
            >
              <JumpIcon />
              <span>{tr("회의에서 보기")}</span>
              <span className="font-mono tracking-[var(--tracking-mono)]">
                {evidence}
              </span>
            </button>
          ) : (
            <span className="inline-flex items-center px-1 py-0.5 text-2xs font-medium text-[color:var(--text-faint)]">
              {tr("증거 없음")}
            </span>
          )}
          {speaker && (
            <span className="text-2xs text-[color:var(--text-faint)]">
              {trx("{0}의 발언", speaker)}
            </span>
          )}
          {confidence && (
            <span
              className={cn(
                "text-2xs",
                confidence === "medium"
                  ? "text-[color:var(--amber-text)]"
                  : "text-[color:var(--text-faint)]",
              )}
            >
              {CONFIDENCE_LABEL[confidence]}
            </span>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label={
                typeof children === "string"
                  ? `${dismissLabel}: ${children}`
                  : dismissLabel
              }
              className="ml-auto inline-flex items-center rounded-xs px-1.5 py-0.5 text-2xs font-medium text-[color:var(--text-muted)] outline-none transition-colors hover:bg-[var(--gray-2)] hover:text-foreground focus-visible:[box-shadow:var(--focus-ring)]"
            >
              {dismissLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export { LensItem };
