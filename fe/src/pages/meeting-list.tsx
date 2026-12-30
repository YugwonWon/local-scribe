import * as React from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { PageHeader } from "@/shared/ui/page-header";
import { SegmentedControl } from "@/shared/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { cn } from "@/shared/lib/utils";
import { LensOverview } from "@/features/lens/ui/lens-overview";
import { useFolders } from "@/features/meeting/api/folders";
import { useMeetings } from "@/features/meeting/api/meetings";
import {
  DEFAULT_PAGE_SIZE,
  matchesTab,
  PAGE_SIZES,
  readListParams,
  sortMeetings,
  type MeetingListPageSize,
  type MeetingListSort,
  type MeetingListTab,
} from "@/features/meeting/lib/meeting-list";
import { CenterState, Spinner } from "@/features/meeting/ui/center-state";
import { Icon } from "@/features/meeting/ui/icons";
import { MeetingCard } from "@/features/meeting/ui/meeting-card";
import { MeetingDropzone } from "@/features/meeting/ui/meeting-dropzone";
import { NewMeetingDialog } from "@/features/meeting/ui/new-meeting-dialog";
import { useSpeakers } from "@/features/speaker/api/speakers";
import { tr, trx } from "@/shared/i18n/tr";

const TAB_OPTIONS: { value: MeetingListTab; label: string }[] = [
  { value: "all", label: tr("전체") },
  { value: "mine", label: tr("내가 참여한 회의") },
  { value: "decisions", label: tr("결정 있는 회의") },
  { value: "fav", label: tr("즐겨찾기") },
];

const SORT_LABEL: Record<MeetingListSort, string> = {
  newest: tr("최신순"),
  oldest: tr("오래된순"),
  longest: tr("긴 회의순"),
};

const linkClass =
  "link-mark rounded-xs text-sm font-medium text-[color:var(--text-link)] outline-none focus-visible:[box-shadow:var(--focus-ring)]";

function pageWindow(page: number, last: number): number[] {
  const start = Math.max(1, Math.min(page - 2, last - 4));
  const end = Math.min(last, start + 4);
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-border px-6 py-14 text-center">
      {children}
    </div>
  );
}

/**
 * `/meetings`(전체)와 `/folders/:folderId`(폴더)의 카드형 회의 목록. 데이터는 사이드바와
 * 같은 `useMeetings()` 캐시이고, 거르기·정렬·페이지 나누기는 여기서 한다.
 * 탭·정렬·페이지는 URL 검색 파라미터라 회의를 열었다 돌아와도 유지된다. 페이지 크기도
 * 나중에 같은 방식으로 붙였다.
 */
export function MeetingListPage() {
  const { folderId } = useParams();
  const [params, setParams] = useSearchParams();
  const { tab, sort, page, size } = readListParams(params);
  const meetings = useMeetings();
  const folders = useFolders();
  const speakers = useSpeakers();
  const navigate = useNavigate();
  const [newMeeting, setNewMeeting] = React.useState<{
    source: "file" | "live";
    file: File | null;
  } | null>(null);

  const update = (next: {
    tab?: MeetingListTab;
    sort?: MeetingListSort;
    page?: number;
    size?: MeetingListPageSize;
  }) => {
    const p = new URLSearchParams(params);
    const set = (key: string, value: string | null) =>
      value ? p.set(key, value) : p.delete(key);
    if (next.tab !== undefined) {
      set("tab", next.tab === "all" ? null : next.tab);
      p.delete("page");
    }
    if (next.sort !== undefined) {
      set("sort", next.sort === "newest" ? null : next.sort);
      p.delete("page");
    }
    if (next.size !== undefined) {
      set("size", next.size === DEFAULT_PAGE_SIZE ? null : String(next.size));
      p.delete("page");
    }
    if (next.page !== undefined)
      set("page", next.page > 1 ? String(next.page) : null);
    setParams(p);
  };

  if (meetings.isPending || (folderId && folders.isPending)) {
    return (
      <CenterState busy className="min-h-0">
        <Spinner />
        <p className="text-sm text-[color:var(--text-muted)]">
          {tr("회의를 불러오는 중…")}
        </p>
      </CenterState>
    );
  }

  // 보일 데이터가 없을 때만 오류 화면이다 — 처리 중이면 3초마다 다시 읽는데, 그 백그라운드
  // 재조회 한 번의 실패가 채워져 있던 목록을 덮지 않게 한다 (meeting.tsx와 같은 원칙).
  if (
    (meetings.isError && !meetings.data) ||
    (folderId && folders.isError && !folders.data)
  ) {
    return (
      <CenterState className="min-h-0">
        <Icon
          name="inbox"
          size={22}
          className="text-[color:var(--text-faint)]"
        />
        <p className="text-sm text-[color:var(--text-muted)]">
          {tr("회의를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.")}
        </p>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            void meetings.refetch();
            if (folderId) void folders.refetch();
          }}
        >
          {tr("다시 시도")}
        </Button>
      </CenterState>
    );
  }

  const folder = folderId
    ? folders.data?.find((f) => f.id === folderId)
    : undefined;
  if (folderId && !folder) {
    return (
      <CenterState className="min-h-0">
        <Icon
          name="folder"
          size={22}
          className="text-[color:var(--text-faint)]"
        />
        <p className="text-base font-semibold text-foreground">
          {tr("폴더를 찾을 수 없습니다")}
        </p>
        <Link to="/meetings" className={linkClass}>
          {tr("전체 회의")}
        </Link>
      </CenterState>
    );
  }

  const scoped = folderId
    ? meetings.data.filter((m) => m.folderId === folderId)
    : meetings.data;
  const noMe =
    tab === "mine" && speakers.isSuccess && !speakers.data.some((s) => s.isMe);
  const rows = sortMeetings(
    scoped.filter((m) => matchesTab(m, tab)),
    sort,
  );
  const lastPage = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, lastPage);
  const from = (current - 1) * size;
  const visible = rows.slice(from, from + size);
  const now = new Date();

  return (
    <main className="min-h-0 flex-1 overflow-y-auto px-8 pt-6 pb-10 text-foreground">
      <div className="flex flex-col gap-6">
        <PageHeader
          title={folder ? folder.name : tr("전체 회의")}
          badge={
            <Badge
              variant="accent"
              aria-label={tr("회의 {0}개", scoped.length)}
            >
              {scoped.length}
            </Badge>
          }
          description={tr(
            "녹음을 업로드하거나 바로 녹음하면 화자별 발화·요약·할 일로 정리합니다",
          )}
          actions={
            <>
              <SegmentedControl
                aria-label={tr("회의 범위")}
                options={TAB_OPTIONS}
                value={tab}
                onChange={(value) => update({ tab: value })}
              />
              <Select
                value={sort}
                onValueChange={(value) =>
                  update({ sort: value as MeetingListSort })
                }
              >
                <SelectTrigger
                  size="sm"
                  aria-label={tr("정렬")}
                  className="w-auto"
                >
                  <span className="text-[color:var(--text-muted)]">
                    {tr("정렬:")}
                  </span>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  {(Object.keys(SORT_LABEL) as MeetingListSort[]).map((key) => (
                    <SelectItem key={key} value={key}>
                      {SORT_LABEL[key]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          }
        />

        <MeetingDropzone
          compact={scoped.length > 0}
          onFile={(file) => setNewMeeting({ source: "file", file })}
          onRecord={() => setNewMeeting({ source: "live", file: null })}
        />
        <NewMeetingDialog
          open={newMeeting !== null}
          onOpenChange={(open) => {
            if (!open) setNewMeeting(null);
          }}
          onCreated={(id) => navigate(`/meetings/${id}`)}
          defaultFolderId={folderId}
          initialSource={newMeeting?.source}
          initialFile={newMeeting?.file}
        />

        {scoped.length === 0 ? null : (
          <>
            <LensOverview folderId={folderId} />
            {noMe ? (
              <EmptyNote>
                <p className="text-sm text-[color:var(--text-muted)]">
                  {tr(
                    "화자 관리에서 ‘나’를 지정하면 내가 참여한 회의만 모아 볼 수 있습니다.",
                  )}
                </p>
                <Link to="/speakers" className={linkClass}>
                  {tr("화자 관리로 가기")}
                </Link>
              </EmptyNote>
            ) : visible.length === 0 ? (
              <EmptyNote>
                <p className="text-sm text-[color:var(--text-muted)]">
                  {tr("조건에 맞는 회의가 없습니다.")}
                </p>
              </EmptyNote>
            ) : (
              <>
                <ul
                  aria-label={tr("회의 목록")}
                  className="flex flex-col divide-y divide-border border-y border-border"
                >
                  {visible.map((m) => (
                    <li key={m.id}>
                      <MeetingCard meeting={m} now={now} />
                    </li>
                  ))}
                </ul>
                <footer className="flex items-center justify-between gap-4 pt-1">
                  <div className="flex items-center gap-3">
                    <p className="text-sm text-[color:var(--text-muted)]">
                      {trx(
                        "표시 중: {0}–{1} / 총 {2}개 회의",
                        from + 1,
                        from + visible.length,
                        rows.length,
                      )}
                    </p>
                    <Select
                      value={String(size)}
                      onValueChange={(value) =>
                        update({ size: Number(value) as MeetingListPageSize })
                      }
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label={tr("페이지당 회의 수")}
                        className="w-auto"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PAGE_SIZES.map((n) => (
                          <SelectItem key={n} value={String(n)}>
                            {trx("{0}개씩", n)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {lastPage > 1 ? (
                    <nav
                      aria-label={tr("페이지")}
                      className="flex items-center gap-1"
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={current === 1}
                        onClick={() => update({ page: current - 1 })}
                      >
                        {tr("이전")}
                      </Button>
                      {pageWindow(current, lastPage).map((n) => (
                        <Button
                          key={n}
                          variant="ghost"
                          size="sm"
                          aria-label={tr("{0}페이지", n)}
                          aria-current={n === current ? "page" : undefined}
                          className={cn(
                            "min-w-7 px-2",
                            n === current &&
                              "bg-[var(--accent-bg)] text-[color:var(--accent-text)] hover:bg-[var(--accent-bg)] hover:text-[color:var(--accent-text)]",
                          )}
                          onClick={() => update({ page: n })}
                        >
                          {n}
                        </Button>
                      ))}
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={current === lastPage}
                        onClick={() => update({ page: current + 1 })}
                      >
                        {tr("다음")}
                      </Button>
                    </nav>
                  ) : null}
                </footer>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
