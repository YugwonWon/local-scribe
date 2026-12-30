import * as React from "react";

import { formatClock } from "@/features/meeting/api/mappers";
import { speakerTint } from "@/features/speaker/lib/tint";
import { MeetingGroupHeader } from "@/shared/ui/meeting-group-header";
import { PageHeader } from "@/shared/ui/page-header";
import { Utterance } from "@/shared/ui/utterance";
import { toast } from "@/shared/ui/use-toast";
import type { SavedUtterance } from "../api/types";
import {
  useRemoveSavedUtterance,
  useSavedUtterances,
} from "../api/saved-utterances";
import { tr } from "@/shared/i18n/tr";

type MeetingGroup = {
  meeting: SavedUtterance["meeting"];
  items: SavedUtterance[];
};

/**
 * 목록은 서버에서 회의 우선으로 정렬되어 오므로 연속 구간이 곧 회의 그룹이다.
 * 구간이 페이지 경계에 걸려도 다음 페이지 첫 항목이 같은 회의면 그대로 이어진다.
 */
function groupByMeeting(items: SavedUtterance[]): MeetingGroup[] {
  const groups: MeetingGroup[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.meeting.id === item.meeting.id) last.items.push(item);
    else groups.push({ meeting: item.meeting, items: [item] });
  }
  return groups;
}

export function SavedUtteranceDashboard() {
  const list = useSavedUtterances();
  const remove = useRemoveSavedUtterance();
  const sentinel = React.useRef<HTMLDivElement>(null);

  const items = React.useMemo(
    () => list.data?.pages.flatMap((page) => page.items) ?? [],
    [list.data],
  );
  const groups = React.useMemo(() => groupByMeeting(items), [items]);

  React.useEffect(() => {
    const target = sentinel.current;
    if (!target || !list.hasNextPage || list.isFetchingNextPage) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) list.fetchNextPage();
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [list.fetchNextPage, list.hasNextPage, list.isFetchingNextPage]);

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 px-8 pt-6">
      <PageHeader
        title={tr("저장한 발언")}
        description={tr("저장한 발언을 회의별로 모아서 확인합니다")}
      />
      <div className="min-h-0 flex-1 overflow-y-auto border-t border-border pt-4 pb-8">
        <div className="flex flex-col">
          {list.isLoading && (
            <p
              role="status"
              aria-busy="true"
              className="py-8 text-center text-sm text-[color:var(--text-muted)]"
            >
              {tr("불러오는 중…")}
            </p>
          )}
          {list.isError && (
            <p
              role="alert"
              className="py-8 text-center text-sm text-[color:var(--text-muted)]"
            >
              {tr("목록을 불러오지 못했습니다.")}{" "}
              <button
                type="button"
                className="underline"
                onClick={() => list.refetch()}
              >
                {tr("다시 시도")}
              </button>
            </p>
          )}
          {list.isSuccess && items.length === 0 && (
            <p className="py-8 text-center text-sm text-[color:var(--text-muted)]">
              {tr("발언을 저장하면 여기에서 다시 확인할 수 있습니다.")}
            </p>
          )}
          {groups.map((group, index) => {
            // 마지막 그룹은 아직 다 받지 않았을 수 있어 개수를 말할 수 없다.
            const settled = index < groups.length - 1 || !list.hasNextPage;
            return (
              <section
                key={group.meeting.id}
                className={
                  index > 0
                    ? "mt-5 border-t border-[color:var(--border-subtle)] pt-4"
                    : undefined
                }
              >
                <MeetingGroupHeader
                  meetingId={group.meeting.id}
                  title={group.meeting.title}
                  recordedAt={group.meeting.recordedAt}
                  count={settled ? group.items.length : undefined}
                />
                <div className="flex flex-col gap-px rounded-md bg-[var(--surface-card)] py-1">
                  {group.items.map((item) => (
                    <Utterance
                      key={item.id}
                      className="scroll-mt-14"
                      time={formatClock(item.startMs)}
                      speaker={
                        item.speakerId ? speakerTint(item.speakerId) : undefined
                      }
                      name={item.speakerName ?? tr("알 수 없음")}
                      saved
                      savedBadge={false}
                      savePending={remove.isPending}
                      onSaveToggle={() =>
                        remove.mutate(
                          { id: item.id, utteranceId: item.utteranceId },
                          {
                            onError: () => {
                              toast({
                                variant: "error",
                                title: tr("저장한 발언을 변경하지 못했습니다."),
                              });
                            },
                          },
                        )
                      }
                      to={
                        item.utteranceId
                          ? `/meetings/${item.meeting.id}?u=${item.utteranceId}`
                          : undefined
                      }
                    >
                      {item.text}
                    </Utterance>
                  ))}
                </div>
              </section>
            );
          })}
          <div ref={sentinel} aria-hidden className="h-px" />
          {list.isFetchingNextPage && (
            <p
              role="status"
              aria-busy="true"
              className="py-2 text-center text-sm text-[color:var(--text-muted)]"
            >
              {tr("더 불러오는 중…")}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
