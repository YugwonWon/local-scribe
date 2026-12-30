import * as React from "react";

import { Avatar } from "@/shared/ui/avatar";
import { Checkbox } from "@/shared/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { IconButton } from "@/shared/ui/icon-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { cn } from "@/shared/lib/utils";

import type { LensExtractionStatus } from "../api/lenses";
import type { JobRun } from "../api/types";
import type { SummaryModel } from "@/features/settings/api/types";
import { SUMMARY_MODEL_OPTIONS } from "@/features/settings/lib/presets";
import type {
  LensEntry,
  LensKind,
  Meeting,
  SummarySegmentView,
} from "../model/types";
import { LENS_META } from "@/features/lens/model/meta";
import { Icon } from "./icons";
import { NotePane } from "./note-pane";
import { WorkingRow } from "./working-row";
import { tr, trServer, trx } from "@/shared/i18n/tr";

/**
 * 회의 전체를 묶은 핵심 요약을 맨 위에 두고, 정해진 것(결정·할 일·약속) → 누가 무슨 말을 했나 →
 * 남은 쟁점 → 단락별 요약 순으로 좁혀 간다. 참석자는 전사 헤더 메타(참석자 N명)와 발화 필에도 있어 아래로 내렸다.
 *
 * 요약 모델 선택은 가끔 쓰는 설정이라 맨 아래에 둔다. 파일 탭은 원본 파일명 하나만 담을 수 있어
 * 녹음 회의에서는 늘 비고 "공유된 파일"을 암시하므로 — 전사 헤더 더보기 메뉴의
 * "원본 파일"에 둔다.
 */

function CheckCircle() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M5 8l2 2 4-4.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SecHead({
  title,
  count,
  onMore,
  moreLabel = tr("모두 보기"),
}: {
  title: string;
  count?: number;
  onMore?: () => void;
  moreLabel?: string;
}) {
  return (
    <div className="mb-[11px] flex items-center gap-[7px]">
      <span className="text-base font-semibold tracking-[-0.01em] text-foreground">
        {title}
      </span>
      {count != null && (
        <span className="font-mono text-xs text-[color:var(--text-faint)]">
          {count}
        </span>
      )}
      <div className="flex-1" />
      {onMore && (
        <button
          type="button"
          onClick={onMore}
          className="cursor-pointer rounded-xs text-xs font-medium link-mark text-[color:var(--text-link)] outline-none focus-visible:[box-shadow:var(--focus-ring)]"
        >
          {moreLabel}
        </button>
      )}
    </div>
  );
}

function Section({
  children,
  last,
}: {
  children: React.ReactNode;
  last?: boolean;
}) {
  return (
    <div
      className={cn(
        "px-4 py-4",
        !last && "border-b border-[color:var(--border-subtle)]",
      )}
    >
      {children}
    </div>
  );
}

function Bullets({
  items,
  className,
}: {
  items: string[];
  className?: string;
}) {
  return (
    <ul className={cn("flex flex-col gap-[7px]", className)}>
      {items.map((text, i) => (
        <li
          key={i}
          className="flex gap-[9px] text-sm leading-normal text-[color:var(--text-secondary)]"
        >
          <span
            aria-hidden="true"
            className="mt-[7px] size-1 shrink-0 rounded-full bg-[var(--text-faint)]"
          />
          <span className="text-pretty">{text}</span>
        </li>
      ))}
    </ul>
  );
}

function Overview({ text }: { text: string }) {
  if (!text) return null;
  return (
    <Section>
      <SecHead title={tr("핵심 요약")} />
      <p className="text-sm leading-relaxed text-pretty text-foreground">
        {text}
      </p>
    </Section>
  );
}

function SpeakerViews({ meeting }: { meeting: Meeting }) {
  if (meeting.speakerPoints.length === 0) return null;
  return (
    <Section>
      <SecHead title={tr("발언자별 의견")} />
      <div className="flex flex-col gap-4">
        {meeting.speakerPoints.map(({ spk, points }) => {
          const s = meeting.speakers[spk];
          return (
            <div key={spk} className="flex flex-col gap-2">
              <div className="flex items-center gap-[7px]">
                <Avatar
                  name={s.name}
                  speaker={s.tint}
                  size="sm"
                  unconfirmed={(meeting.unverified ?? []).includes(spk)}
                />
                <span className="text-sm font-semibold text-foreground">
                  {s.name}
                </span>
              </div>
              <Bullets items={points} />
            </div>
          );
        })}
      </div>
    </Section>
  );
}

function OpenIssues({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <Section>
      <SecHead title={tr("남은 쟁점")} count={items.length} />
      <Bullets items={items} />
    </Section>
  );
}

function Attendees({
  meeting,
  onRename,
  onReassign,
}: {
  meeting: Meeting;
  onRename: (speakerId: string) => void;
  onReassign: (speakerId: string) => void;
}) {
  return (
    <Section last>
      <SecHead title={tr("참석자")} count={meeting.attendees.length} />
      <div className="grid grid-cols-2 gap-x-2 gap-y-[9px]">
        {meeting.attendees.map((a) => {
          const s = meeting.speakers[a];
          const { id } = s;
          const person = (
            <>
              <Avatar
                name={s.name}
                speaker={s.tint}
                size="sm"
                unconfirmed={(meeting.unverified ?? []).includes(a)}
              />
              <span className="text-xs font-semibold whitespace-nowrap text-foreground">
                {s.name}
              </span>
              <span className="truncate text-2xs text-[color:var(--text-faint)]">
                {s.role}
              </span>
            </>
          );
          if (id === null) {
            return (
              <div key={a} className="flex min-w-0 items-center gap-[7px]">
                {person}
              </div>
            );
          }
          return (
            <DropdownMenu key={a}>
              <DropdownMenuTrigger
                aria-label={tr("{0} 화자 고치기", s.name)}
                className="-mx-1 flex min-w-0 cursor-pointer items-center gap-[7px] rounded-sm px-1 py-0.5 text-left outline-none hover:bg-[var(--surface-hover)] focus-visible:[box-shadow:var(--focus-ring)] data-[state=open]:bg-[var(--surface-hover)]"
              >
                {person}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onSelect={() => onRename(id)}>
                  {tr("이름 바꾸기")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onReassign(id)}>
                  {tr("다른 화자로 바꾸기")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          );
        })}
      </div>
    </Section>
  );
}

function EntryText({
  entry,
  onJump,
  className,
}: {
  entry: LensEntry;
  onJump: (utteranceId: string) => void;
  className?: string;
}) {
  const base = cn("min-w-0 flex-1 text-sm leading-snug text-pretty", className);
  if (!entry.ev) return <span className={base}>{entry.text}</span>;
  return (
    <button
      type="button"
      title={tr("근거 발언으로 이동")}
      onClick={() => onJump(entry.ev)}
      className={cn(
        base,
        "cursor-pointer rounded-xs text-left outline-none hover:bg-[var(--surface-hover)] active:translate-y-[0.5px] focus-visible:[box-shadow:var(--focus-ring)]",
      )}
    >
      {entry.text}
    </button>
  );
}

const CONFIDENCE_LABEL = {
  high: tr("확신 높음"),
  medium: tr("확신 보통"),
  low: tr("확신 낮음"),
} as const;

/**
 * 항목 아래 한 줄: 담당자와 기한, 근거 발화를 누가 했는지, 추출 모델의 확신도. 토크쇼의 "결정"처럼 의견이
 * 결정으로 뽑힌 건 말한 사람과 확신도를 보면 바로 가려진다. 힌트일 뿐 막지 않는다. 글 옆이 아니라 아래에
 * 두어야 좁은 칸에서 글이 잘게 꺾이지 않는다.
 */
function EntryMeta({
  kind,
  entry,
  meeting,
}: {
  kind: LensKind;
  entry: LensEntry;
  meeting: Meeting;
}) {
  const person = (spk?: number) => (spk == null ? null : meeting.speakers[spk]);
  // 결정은 맡은 사람과 기한이 있는 일이 아니다.
  const who = kind === "decision" ? null : person(entry.who);
  const due = kind === "decision" ? undefined : entry.due;
  // 담당자가 스스로 한 말이면 이름을 되풀이하지 않는다.
  const sayer =
    who && entry.who === entry.speaker ? null : person(entry.speaker);
  const confidence = entry.confidence
    ? CONFIDENCE_LABEL[entry.confidence]
    : null;
  if (!who && !due && !sayer && !confidence) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-2xs text-[color:var(--text-faint)]">
      {who && (
        <span
          className="inline-flex items-center rounded-xs px-1.5 py-0.5 font-semibold"
          style={{
            color: `var(--spk-${who.tint}-text)`,
            background: `var(--spk-${who.tint}-bg)`,
          }}
        >
          {who.name}
        </span>
      )}
      {due && (
        <span className="text-[color:var(--text-secondary)]">
          {trx("{0}까지", due)}
        </span>
      )}
      {sayer && <span>{trx("{0}의 발언", sayer.name)}</span>}
      {sayer && confidence && <span aria-hidden="true">·</span>}
      {confidence && (
        <span
          className={cn(
            entry.confidence === "medium" && "text-[color:var(--amber-text)]",
          )}
        >
          {confidence}
        </span>
      )}
    </span>
  );
}

// "결정 아님"으로 치운 항목은 worker가 같은 (종류, 근거 발화)로 재추출해도 되살리지 않는다
// (be/worker/localscribe_worker/db/lenses.py).
function DismissButton({
  kind,
  entry,
  onDismiss,
}: {
  kind: LensKind;
  entry: LensEntry;
  onDismiss: (id: string) => void;
}) {
  return (
    <IconButton
      label={`${LENS_META[kind].dismiss}: ${entry.text}`}
      title={LENS_META[kind].dismiss}
      size="sm"
      className="-mt-0.5 shrink-0 opacity-0 transition-opacity group-hover/entry:opacity-100 focus-visible:opacity-100"
      onClick={() => onDismiss(entry.id)}
    >
      <Icon name="x" size={14} />
    </IconButton>
  );
}

function LensSection({
  kind,
  items,
  marker,
  meeting,
  onMore,
  onJump,
  onDismiss,
}: {
  kind: LensKind;
  items: LensEntry[];
  marker: React.ReactNode;
  meeting: Meeting;
  onMore?: () => void;
  onJump: (utteranceId: string) => void;
  onDismiss: (id: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <Section>
      <SecHead
        title={LENS_META[kind].label}
        count={items.length}
        onMore={onMore}
      />
      <div className="flex flex-col gap-[9px]">
        {items.map((it) => (
          <div key={it.id} className="group/entry flex items-start gap-[9px]">
            <span className="mt-px shrink-0 text-[color:var(--accent-solid)]">
              {marker}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <EntryText
                entry={it}
                onJump={onJump}
                className="text-foreground"
              />
              <EntryMeta kind={kind} entry={it} meeting={meeting} />
            </span>
            <DismissButton kind={kind} entry={it} onDismiss={onDismiss} />
          </div>
        ))}
      </div>
    </Section>
  );
}

function Todos({
  lenses,
  meeting,
  onToggle,
  onMore,
  onJump,
  onDismiss,
}: {
  lenses: Partial<Record<LensKind, LensEntry[]>>;
  meeting: Meeting;
  onToggle: (id: string, done: boolean) => void;
  onMore?: () => void;
  onJump: (utteranceId: string) => void;
  onDismiss: (id: string) => void;
}) {
  const items = lenses.action ?? [];
  if (items.length === 0) return null;
  return (
    <Section>
      <SecHead
        title={LENS_META.action.label}
        count={items.length}
        onMore={onMore}
      />
      <div className="flex flex-col gap-[11px]">
        {items.map((it) => (
          <div key={it.id} className="group/entry flex items-start gap-[9px]">
            <span className="mt-px">
              <Checkbox
                aria-label={tr("완료: {0}", it.text)}
                checked={it.done}
                onChange={() => onToggle(it.id, !it.done)}
              />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <EntryText
                entry={it}
                onJump={onJump}
                className={
                  it.done
                    ? "text-[color:var(--text-muted)] line-through"
                    : "text-foreground"
                }
              />
              <EntryMeta kind="action" entry={it} meeting={meeting} />
            </span>
            <DismissButton kind="action" entry={it} onDismiss={onDismiss} />
          </div>
        ))}
      </div>
    </Section>
  );
}

function TopicList({ topics }: { topics: string[] }) {
  return (
    <Section>
      <SecHead title={tr("주요 주제")} count={topics.length} />
      {topics.length === 0 ? (
        <p className="text-sm text-[color:var(--text-faint)]">
          {tr("추출된 주제가 없습니다.")}
        </p>
      ) : (
        <ul className="flex flex-col gap-[9px]">
          {topics.map((t, i) => (
            <li
              key={i}
              className="flex gap-[9px] text-sm leading-normal text-[color:var(--text-secondary)]"
            >
              <span
                aria-hidden="true"
                className="mt-[7px] size-1 shrink-0 rounded-full bg-[var(--accent-solid)]"
              />
              <span className="text-pretty">{t}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function SummarySegments({
  segments,
  onJump,
}: {
  segments: SummarySegmentView[];
  onJump: (utteranceId: string) => void;
}) {
  const [closed, setClosed] = React.useState<Record<string, boolean>>({});
  if (segments.length === 0) return null;
  const allClosed = segments.every((s) => closed[s.id]);
  return (
    <Section>
      <SecHead
        title={tr("단락별 요약")}
        count={segments.length}
        moreLabel={allClosed ? tr("모두 펼치기") : tr("모두 접기")}
        onMore={() =>
          setClosed(Object.fromEntries(segments.map((s) => [s.id, !allClosed])))
        }
      />
      <ul className="flex flex-col">
        {segments.map((s) => {
          const expanded = !closed[s.id];
          return (
            <li key={s.id} className="flex flex-col">
              {/* 시각(11px mono)과 제목(13px)은 크기도 세로 패딩도 달라
                  items-start로는 글자가 어긋난다 — 베이스라인으로 맞춘다. */}
              <div className="flex items-baseline gap-[7px]">
                <button
                  type="button"
                  aria-label={tr("{0}로 이동", s.t)}
                  onClick={() => onJump(s.startUtteranceId)}
                  className="shrink-0 cursor-pointer rounded-xs py-1 font-mono text-2xs link-mark text-[color:var(--text-link)] outline-none active:translate-y-[0.5px] focus-visible:[box-shadow:var(--focus-ring)]"
                >
                  {s.t}
                </button>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setClosed((c) => ({ ...c, [s.id]: !c[s.id] }))}
                  className="min-w-0 flex-1 cursor-pointer rounded-xs py-1 text-left text-sm leading-snug text-pretty text-foreground outline-none hover:bg-[var(--surface-hover)] active:translate-y-[0.5px] focus-visible:[box-shadow:var(--focus-ring)]"
                >
                  {s.title}
                </button>
              </div>
              {expanded && (
                <Bullets
                  items={s.bullets}
                  className="mt-[5px] mb-[9px] ml-[46px]"
                />
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/**
 * 렌즈 섹션이 비어 있는 이유를 설명하고 실행 길을 준다. `extractionStatus`가
 * null이면 이 처리 버전에서 추출을 돌린 적이 없다는 뜻 — 업로드에서 미뤘거나
 * 워커에 렌즈 모델이 없다. 'done'이면 돌렸는데 뽑을 게 없었던 것이라 아무것도
 * 그리지 않는다(0건이면 섹션이 스스로 사라진다는 제품 원칙 유지).
 */
function LensState({
  meetingStatus,
  status,
  run,
  summaryBusy,
  onExtract,
  extracting,
  onCancel,
}: {
  meetingStatus: Meeting["status"];
  status: LensExtractionStatus | null;
  run: JobRun | null;
  /** 요약을 먼저 만든다 — 그동안 할 일 찾기는 기다린다. */
  summaryBusy: boolean;
  onExtract: () => void;
  extracting: boolean;
  onCancel: () => void;
}) {
  if (status === "done") return null;
  if (status === "queued" || status === "running" || extracting) {
    const waiting = status === "queued" && run?.status !== "running";
    return (
      <Section>
        <WorkingRow
          label={
            !waiting
              ? tr("할 일과 결정을 찾고 있습니다")
              : summaryBusy
                ? tr("요약이 끝나면 할 일과 결정을 찾습니다")
                : tr("할 일과 결정을 찾을 차례를 기다리고 있습니다")
          }
          waiting={waiting}
          run={run}
          // extracting만 true면(응답 전) 아직 잡이 없어 취소가 409다 — 서버 상태에서만
          onCancel={
            status === "queued" || status === "running" ? onCancel : undefined
          }
        />
      </Section>
    );
  }
  // 처리 전 409 안내는 요약 블록이 이미 한다.
  if (meetingStatus !== "done") return null;
  return (
    <Section>
      <div
        className="flex flex-col items-start gap-2"
        {...(status === "failed" ? { role: "alert" } : {})}
      >
        <p className="text-sm text-[color:var(--text-faint)]">
          {status === "failed"
            ? tr("할 일과 결정을 찾지 못했습니다.")
            : tr("아직 할 일과 결정을 찾지 않았습니다.")}
        </p>
        <button
          type="button"
          onClick={onExtract}
          className="cursor-pointer rounded-xs text-xs font-medium link-mark text-[color:var(--text-link)] outline-none active:translate-y-[0.5px] focus-visible:[box-shadow:var(--focus-ring)]"
        >
          {status === "failed" ? tr("다시 찾기") : tr("지금 찾기")}
        </button>
      </div>
    </Section>
  );
}

function SummaryState({
  meetingStatus,
  status,
  run,
  error,
  onRegenerate,
  regenerating,
  onCancel,
}: {
  meetingStatus: Meeting["status"];
  status: Meeting["summaryStatus"];
  run: JobRun | null;
  error: Meeting["summaryError"];
  onRegenerate: () => void;
  regenerating: boolean;
  onCancel: () => void;
}) {
  if (status === "queued" || status === "running" || regenerating) {
    const waiting = status === "queued" && run?.status !== "running";
    return (
      <Section>
        <WorkingRow
          label={
            waiting
              ? tr("요약을 만들 차례를 기다리고 있습니다")
              : tr("요약을 만들고 있습니다")
          }
          waiting={waiting}
          run={run}
          // regenerating만 true면(응답 전) 아직 잡이 없어 취소가 409다 — 서버 상태에서만
          onCancel={
            status === "queued" || status === "running" ? onCancel : undefined
          }
        />
      </Section>
    );
  }
  // 처리 전 요약 요청은 서버가 늘 409로 거부한다.
  if (meetingStatus !== "done") {
    return (
      <Section>
        <p className="text-sm text-[color:var(--text-faint)]">
          {tr("회의 처리가 끝난 뒤 요약을 만들 수 있습니다.")}
        </p>
      </Section>
    );
  }
  if (status === "failed") {
    return (
      <Section>
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-sm text-[color:var(--text-muted)]">
            {error?.code === "cancelled"
              ? tr("요약을 취소했습니다.")
              : tr("요약을 만들지 못했습니다.")}
          </p>
          {/* 사유가 없으면 아무것도 그리지 않는다 — 예전 상태 엔드포인트는
              flat string이라 "실패"만 알고 이유를 실을 자리가 없었다. */}
          {(error?.message || error?.code) && (
            <p className="text-xs text-[color:var(--text-faint)]">
              {error.message ? trServer(error.message) : error.code}
            </p>
          )}
          <button
            type="button"
            onClick={onRegenerate}
            className="cursor-pointer rounded-xs text-xs font-medium link-mark text-[color:var(--text-link)] outline-none active:translate-y-[0.5px] focus-visible:[box-shadow:var(--focus-ring)]"
          >
            {tr("요약 다시 만들기")}
          </button>
        </div>
      </Section>
    );
  }
  // status === null — 현재 처리 버전의 요약이 없는 회의(업로드·녹음에서 "나중에
  // 실행"을 골랐거나, 이 회의가 그 전에 처리됨).
  // 빈 화면 대신 만들 길을 준다.
  return (
    <Section>
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm text-[color:var(--text-faint)]">
          {tr("아직 요약이 없습니다.")}
        </p>
        <button
          type="button"
          onClick={onRegenerate}
          className="cursor-pointer rounded-xs text-xs font-medium link-mark text-[color:var(--text-link)] outline-none active:translate-y-[0.5px] focus-visible:[box-shadow:var(--focus-ring)]"
        >
          {tr("요약 만들기")}
        </button>
      </div>
    </Section>
  );
}

type InsightPaneProps = {
  meeting: Meeting;
  lenses: Partial<Record<LensKind, LensEntry[]>>;
  tab: string;
  onTab: (tab: string) => void;
  onToggle: (id: string, done: boolean) => void;
  onDismiss: (id: string) => void;
  onOpenLens: (lens: LensKind) => void;
  onJumpSegment: (utteranceId: string) => void;
  onRegenerateSummary: () => void;
  summaryModel: SummaryModel | undefined;
  onSummaryModelChange: (model: SummaryModel) => void;
  regenerating: boolean;
  /** 요약 작업의 진행. 아직 받지 못했거나 돌린 적이 없으면 null. */
  summaryRun: JobRun | null;
  /** 현재 처리 버전의 렌즈 추출 상태. null = 이 버전에서 돌린 적 없음. */
  lensExtractionStatus: LensExtractionStatus | null;
  lensRun: JobRun | null;
  onExtractLenses: () => void;
  extracting: boolean;
  onCancelSummary: () => void;
  onCancelLenses: () => void;
  onRenameSpeaker: (speakerId: string) => void;
  onReassignSpeaker: (speakerId: string) => void;
};

export function InsightPane({
  meeting,
  lenses,
  tab,
  onTab,
  onToggle,
  onDismiss,
  onOpenLens,
  onJumpSegment,
  onRegenerateSummary,
  summaryModel,
  onSummaryModelChange,
  regenerating,
  summaryRun,
  lensExtractionStatus,
  lensRun,
  onExtractLenses,
  extracting,
  onCancelSummary,
  onCancelLenses,
  onRenameSpeaker,
  onReassignSpeaker,
}: InsightPaneProps) {
  const settled = meeting.summaryStatus === "done" && !regenerating;
  return (
    <aside
      aria-label={tr("인사이트")}
      className="flex w-[var(--rail-insight)] shrink-0 flex-col overflow-hidden border-l border-border bg-[var(--surface-panel)]"
    >
      <Tabs
        value={tab}
        onValueChange={onTab}
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <div className="flex shrink-0 items-center border-b border-[color:var(--border-subtle)] bg-[var(--surface-card)] px-3 pt-1">
          <TabsList className="border-b-0">
            <TabsTrigger value="summary">{tr("요약")}</TabsTrigger>
            <TabsTrigger value="notes">{tr("메모")}</TabsTrigger>
          </TabsList>
          {tab === "summary" && settled && (
            <IconButton
              label={tr("요약 다시 만들기")}
              size="sm"
              className="ml-auto"
              onClick={onRegenerateSummary}
            >
              <Icon name="sparkles" size={14} />
            </IconButton>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <TabsContent value="summary" className="mt-0">
            {settled ? (
              <Overview text={meeting.overview} />
            ) : (
              <SummaryState
                meetingStatus={meeting.status}
                status={meeting.summaryStatus}
                run={summaryRun}
                error={meeting.summaryError}
                onRegenerate={onRegenerateSummary}
                regenerating={regenerating}
                onCancel={onCancelSummary}
              />
            )}
            <div>
              <LensSection
                kind="decision"
                items={lenses.decision ?? []}
                marker={<CheckCircle />}
                meeting={meeting}
                onMore={() => onOpenLens("decision")}
                onJump={onJumpSegment}
                onDismiss={onDismiss}
              />
              <Todos
                lenses={lenses}
                meeting={meeting}
                onToggle={onToggle}
                onMore={() => onOpenLens("action")}
                onJump={onJumpSegment}
                onDismiss={onDismiss}
              />
              <LensSection
                kind="promise"
                items={lenses.promise ?? []}
                marker={<Icon name="handshake" size={16} />}
                meeting={meeting}
                onMore={() => onOpenLens("promise")}
                onJump={onJumpSegment}
                onDismiss={onDismiss}
              />
              <LensState
                meetingStatus={meeting.status}
                status={lensExtractionStatus}
                run={lensRun}
                summaryBusy={
                  meeting.summaryStatus === "queued" ||
                  meeting.summaryStatus === "running"
                }
                onExtract={onExtractLenses}
                extracting={extracting}
                onCancel={onCancelLenses}
              />
            </div>
            {settled && (
              <>
                <SpeakerViews meeting={meeting} />
                <OpenIssues items={meeting.openIssues} />
                <SummarySegments
                  segments={meeting.segments}
                  onJump={onJumpSegment}
                />
                <TopicList topics={meeting.topics} />
              </>
            )}
            <Attendees
              meeting={meeting}
              onRename={onRenameSpeaker}
              onReassign={onReassignSpeaker}
            />
            {meeting.status === "done" && (
              <div className="flex items-center gap-2 px-3 py-3">
                <span className="text-xs whitespace-nowrap text-[color:var(--text-muted)]">
                  {tr("다시 만들 때 쓸 언어 모델")}
                </span>
                <Select
                  value={summaryModel}
                  onValueChange={(v) => onSummaryModelChange(v as SummaryModel)}
                >
                  <SelectTrigger aria-label={tr("언어 모델")} size="sm">
                    <SelectValue placeholder={tr("전역 설정")} />
                  </SelectTrigger>
                  <SelectContent>
                    {SUMMARY_MODEL_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </TabsContent>
          <TabsContent value="notes" className="mt-0">
            <NotePane meetingId={meeting.id} />
          </TabsContent>
        </div>
      </Tabs>
    </aside>
  );
}
