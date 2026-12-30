import * as React from "react";
import { useSpeakers } from "@/features/speaker/api/speakers";
import { PageHeader } from "@/shared/ui/page-header";
import { Tabs, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { LENS_KINDS, LENS_META } from "../model/meta";
import type { LensFilters, LensKind } from "../model/types";
import {
  useDismissLens,
  useLensList,
  useSetLensCompletion,
} from "../api/lenses";
import { LensFilterBar } from "./lens-filter-bar";
import { LensExtractionBanner } from "./lens-extraction-banner";
import { LensList } from "./lens-list";
import { tr, trx } from "@/shared/i18n/tr";

type Props = {
  lens: LensKind;
  onLens: (k: LensKind) => void;
  onJumpEvidence: (meetingId: string, utteranceId: string) => void;
};

export function LensDashboard({ lens, onLens, onJumpEvidence }: Props) {
  const [filters, setFilters] = React.useState<Omit<LensFilters, "kind">>({
    completion_status: "open",
  });
  // 결정에는 완료가 없으니 열림/완료 필터도 없다 — 늘 열림으로 조회한다.
  const full: LensFilters = {
    kind: lens,
    ...filters,
    ...(lens === "decision" ? { completion_status: "open" } : {}),
  };
  const list = useLensList(full);
  const completion = useSetLensCompletion();
  const { mutate: dismiss } = useDismissLens();

  const speakers = useSpeakers();
  const speakerName = React.useCallback(
    (id: string | null) =>
      id
        ? ((speakers.data ?? []).find((s) => s.id === id)?.name ?? null)
        : null,
    [speakers.data],
  );

  // LensList는 onLoadMore의 identity가 바뀔 때마다 IntersectionObserver를
  // 재생성하므로, 매 렌더 새 화살표 대신 안정된 콜백을 전달한다.
  const { fetchNextPage } = list;
  const onLoadMore = React.useCallback(() => {
    fetchNextPage();
  }, [fetchNextPage]);

  const { mutate: setCompletion } = completion;
  const onToggle = React.useCallback(
    (id: string, done: boolean) => setCompletion({ id, done }),
    [setCompletion],
  );

  const meta = LENS_META[lens];
  const pages = list.data?.pages ?? [];
  const isEmpty = list.isSuccess && pages.every((p) => p.items.length === 0);

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 px-8 pt-6">
      <PageHeader
        title={tr("할 일·결정·약속")}
        description={tr(
          "회의에서 찾은 항목을 한곳에서 확인하고, 항목을 누르면 해당 발언으로 이동합니다",
        )}
      />
      <div className="shrink-0">
        <div>
          <Tabs
            value={lens}
            onValueChange={(v) => onLens(v as LensKind)}
            className="gap-0"
          >
            <TabsList>
              {LENS_KINDS.map((k) => (
                <TabsTrigger key={k} value={k}>
                  {LENS_META[k].label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
        <div className="mt-3">
          <LensFilterBar
            filters={full}
            onChange={(patch) => setFilters((f) => ({ ...f, ...patch }))}
          />
        </div>
      </div>

      <div className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 pb-8">
        <div className="flex flex-col gap-3">
          <LensExtractionBanner />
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
            <div
              role="alert"
              className="py-8 text-center text-sm text-[color:var(--text-muted)]"
            >
              {tr("목록을 불러오지 못했습니다.")}
              <button
                type="button"
                onClick={() => list.refetch()}
                className="ml-2 underline"
              >
                {tr("다시 시도")}
              </button>
            </div>
          )}
          {isEmpty && (
            <p className="py-8 text-center text-sm text-[color:var(--text-muted)]">
              {trx("조건에 맞는 {0} 항목이 없습니다.", meta.label)}
            </p>
          )}
          {list.isSuccess && !isEmpty && (
            <LensList
              pages={pages}
              hasNextPage={!!list.hasNextPage}
              isFetchingNextPage={list.isFetchingNextPage}
              onLoadMore={onLoadMore}
              onToggle={onToggle}
              onDismiss={dismiss}
              onJumpEvidence={onJumpEvidence}
              speakerName={speakerName}
            />
          )}
        </div>
      </div>
    </main>
  );
}
