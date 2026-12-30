import * as React from "react";

import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import { PageHeader } from "@/shared/ui/page-header";
import { useSamplePlayer } from "@/shared/lib/use-sample-player";
import { useSpeakers, type SpeakerItem } from "@/features/speaker/api/speakers";
import { speakerTint } from "@/features/speaker/lib/tint";
import { SpeakerRow } from "@/features/speaker/ui/speaker-row";
import { EnrollSpeakerDialog } from "@/features/speaker/ui/enroll-speaker-dialog";
import { toErrorMessage } from "@/features/speaker/ui/error";
import { tr } from "@/shared/i18n/tr";

function PlusIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="6" y="1.5" width="4" height="8" rx="2" />
      <path d="M3.5 7.5a4.5 4.5 0 009 0M8 12v2.5" />
    </svg>
  );
}

function LoadingState() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="flex flex-col items-center gap-3 py-16 text-[color:var(--text-muted)]"
    >
      <span
        aria-hidden="true"
        className="size-6 animate-spin rounded-full border-2 border-current border-r-transparent"
      />
      <span className="text-sm">{tr("화자 목록을 불러오는 중입니다…")}</span>
    </div>
  );
}

function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <Card padding="lg" className="flex flex-col items-center gap-3 text-center">
      <p className="text-base font-medium text-foreground">
        {tr("화자 목록을 불러오지 못했습니다.")}
      </p>
      <p className="text-sm text-[color:var(--text-muted)]">{message}</p>
      <Button variant="secondary" onClick={onRetry}>
        {tr("다시 시도")}
      </Button>
    </Card>
  );
}

// 등록 버튼은 두지 않는다 — 헤더의 "화자 등록"과 같은 버튼이 한 화면에 두 번 떴었다.
function EmptyState() {
  return (
    <Card
      padding="lg"
      className="flex flex-col items-center gap-4 py-14 text-center"
    >
      <span
        aria-hidden="true"
        className="flex size-12 items-center justify-center rounded-full bg-[var(--accent-2)] text-[color:var(--accent-text)] [&_svg]:size-6"
      >
        <MicIcon />
      </span>
      <div className="flex flex-col gap-1">
        <h2 className="text-h2 font-semibold text-foreground">
          {tr("아직 등록된 화자가 없습니다")}
        </h2>
        <p className="text-sm text-[color:var(--text-muted)]">
          {tr("화자를 등록하면 회의에서 목소리를 자동으로 식별할 수 있습니다.")}
        </p>
      </div>
    </Card>
  );
}

function SpeakerSection({
  title,
  description,
  speakers,
  player,
}: {
  title: string;
  description?: string;
  speakers: SpeakerItem[];
  player: ReturnType<typeof useSamplePlayer>;
}) {
  if (speakers.length === 0) return null;
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <h2 className="flex items-center gap-2 text-h3 font-semibold text-foreground">
          {title}
          <span className="font-mono text-xs text-[color:var(--text-faint)]">
            {speakers.length}
          </span>
        </h2>
        {description ? (
          <p className="text-sm text-[color:var(--text-muted)]">
            {description}
          </p>
        ) : null}
      </div>
      <ul className="flex flex-col gap-2">
        {speakers.map((speaker) => (
          <li key={speaker.id}>
            <SpeakerRow
              speaker={speaker}
              tint={speakerTint(speaker.id)}
              playing={player.playingId === speaker.id}
              onToggleSample={() => {
                if (speaker.sample) player.toggle(speaker.id, speaker.sample);
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SpeakersPage() {
  const [enrollOpen, setEnrollOpen] = React.useState(false);
  const speakers = useSpeakers();
  const player = useSamplePlayer();

  return (
    <main className="min-h-0 flex-1 overflow-y-auto px-8 pt-6 pb-10 text-foreground">
      <div className="flex max-w-5xl flex-col gap-6">
        <PageHeader
          title={tr("화자 관리")}
          description={tr(
            "등록된 화자의 목소리를 관리하고 새 화자를 추가할 수 있습니다",
          )}
          actions={
            <Button iconLeft={<PlusIcon />} onClick={() => setEnrollOpen(true)}>
              {tr("화자 등록")}
            </Button>
          }
        />

        {speakers.isPending ? (
          <LoadingState />
        ) : !speakers.data ? (
          // 데이터가 없을 때만 오류다 — 재조회 실패가 보이던 목록을 덮지 않는다.
          <ErrorState
            message={toErrorMessage(speakers.error)}
            onRetry={() => {
              void speakers.refetch();
            }}
          />
        ) : speakers.data.length === 0 ? (
          <EmptyState />
        ) : (
          <>
            <SpeakerSection
              title={tr("확인 필요")}
              description={tr(
                "회의에서 자동으로 찾은 목소리입니다. 이미 등록된 사람이면 병합하고, 새로운 사람이면 이름을 등록해 주세요.",
              )}
              speakers={speakers.data.filter((s) => s.status === "provisional")}
              player={player}
            />
            <SpeakerSection
              title={tr("등록된 화자")}
              speakers={speakers.data.filter((s) => s.status !== "provisional")}
              player={player}
            />
          </>
        )}
      </div>

      {player.element}
      <EnrollSpeakerDialog open={enrollOpen} onOpenChange={setEnrollOpen} />
    </main>
  );
}
