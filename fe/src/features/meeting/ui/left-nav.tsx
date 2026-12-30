import * as React from "react";
import { Link, useMatch, useNavigate, useParams } from "react-router";

import { BrandMark } from "@/shared/ui/brand-mark";
import { BrandWordmark } from "@/shared/ui/brand-wordmark";
import { Button } from "@/shared/ui/button";
import { Kbd } from "@/shared/ui/kbd";
import { SearchField } from "@/shared/ui/search-field";
import { SidebarItem } from "@/shared/ui/sidebar-item";
import { cn } from "@/shared/lib/utils";

import { useFolders } from "../api/folders";
import { useMeetings } from "../api/meetings";
import { useTags, type TagSummary } from "../api/tags";
import { useRecentMeetingIds } from "../lib/recent-meetings";
import type { MeetingFilter } from "../model/types";
import { FolderSection } from "./folder-section";
import { Icon } from "./icons";
import { MeetingStatusBadge } from "./meeting-status-badge";
import { NavSection } from "./nav-section";
import { NewMeetingDialog } from "./new-meeting-dialog";
import { tr } from "@/shared/i18n/tr";

/**
 * LeftNav — 왼쪽 메뉴. 로고, ⌘K 검색, 새 회의, 묶음별 메뉴, 폴더, 필터, 태그, 회의 목록,
 * 맨 아래에 지금 쓰는 모델과 앱 버전.
 */

function NewMeetingItem({
  onClick,
  disabled,
}: {
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      size="lg"
      fullWidth
      onClick={onClick}
      disabled={disabled}
      iconLeft={<Icon name="plus" size={16} />}
      iconRight={
        <Kbd className="border-transparent bg-transparent text-[color:var(--text-on-accent)] opacity-75">
          N
        </Kbd>
      }
    >
      {tr("새 회의 기록하기")}
    </Button>
  );
}

const FILTER_ITEMS: [MeetingFilter, string][] = [
  ["recent", tr("최근 본")],
  ["fav", tr("즐겨찾기")],
];

function FilterPills({
  value,
  onChange,
}: {
  value: MeetingFilter;
  onChange: (f: MeetingFilter) => void;
}) {
  return (
    <div className="flex gap-3 border-b border-[color:var(--border-subtle)] px-2.5">
      {FILTER_ITEMS.map(([k, label]) => {
        const active = value === k;
        return (
          <button
            key={k}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(k)}
            className={cn(
              "-mb-px cursor-pointer border-b-2 px-0.5 py-1.5 text-xs outline-none transition-colors duration-[80ms] focus-visible:rounded-xs focus-visible:[box-shadow:var(--focus-ring)]",
              active
                ? "border-[color:var(--accent-solid)] font-semibold text-foreground"
                : "border-transparent font-medium text-[color:var(--text-muted)] hover:text-foreground",
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

function TagPills({
  tags,
  value,
  onChange,
}: {
  tags: TagSummary[];
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  return (
    <div className="flex max-h-[88px] shrink-0 flex-wrap gap-1 overflow-y-auto px-1">
      {tags.map((t) => {
        const active = value === t.id;
        return (
          <button
            key={t.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(active ? null : t.id)}
            className={cn(
              "max-w-full cursor-pointer truncate rounded-xs px-1.5 py-[3px] text-xs font-medium outline-none transition-colors duration-[80ms] focus-visible:[box-shadow:var(--focus-ring)]",
              active
                ? "bg-[var(--accent-bg)] text-[color:var(--accent-text)]"
                : "text-[color:var(--text-muted)] hover:bg-[var(--surface-hover)]",
            )}
          >
            #{t.name}
          </button>
        );
      })}
    </div>
  );
}

type LeftNavProps = {
  filter: MeetingFilter;
  onFilter: (f: MeetingFilter) => void;
  onOpenSearch: () => void;
};

export function LeftNav({ filter, onFilter, onOpenSearch }: LeftNavProps) {
  const navigate = useNavigate();
  const { meetingId } = useParams();
  const lensMatch = useMatch("/lenses/:kind");
  const savedMatch = useMatch("/saved-utterances");
  const speakersMatch = useMatch("/speakers");
  const settingsMatch = useMatch("/settings");
  const allMeetingsMatch = useMatch("/meetings");
  const routeFolder = useMatch("/folders/:folderId")?.params.folderId ?? null;
  const [newMeetingOpen, setNewMeetingOpen] = React.useState(false);
  const { data: meetings, isLoading, isError } = useMeetings();
  const recentIds = useRecentMeetingIds();
  const { data: tags = [] } = useTags();
  const [tagFilter, setTagFilter] = React.useState<string | null>(null);
  // 마지막 회의에서 떼어 낸 태그는 목록에서 사라지므로, 그 선택은 풀린 것으로 본다.
  const activeTag = tags.some((t) => t.id === tagFilter) ? tagFilter : null;
  const { data: folders } = useFolders();
  const [folderFilter, setFolderFilter] = React.useState<string | null>(
    routeFolder,
  );
  // 주소를 직접 열거나 뒤로 가기를 해도 좌측 강조가 가운데 칸과 어긋나지 않게 한다.
  const [syncedRouteFolder, setSyncedRouteFolder] = React.useState(routeFolder);
  if (routeFolder !== syncedRouteFolder) {
    setSyncedRouteFolder(routeFolder);
    if (routeFolder) setFolderFilter(routeFolder);
  }
  const selectFolder = (id: string) => {
    setFolderFilter(id);
    navigate(`/folders/${id}`);
  };
  const selectAllMeetings = () => {
    setFolderFilter(null);
    navigate("/meetings");
  };
  // 태그와 같다 — 지워져 목록에서 사라진 폴더의 선택은 풀린 것으로 본다.
  const activeFolder = folders?.some((f) => f.id === folderFilter)
    ? folderFilter
    : null;

  // N은 조합키가 없는 글자라 입력란에서 그대로 타이핑돼야 한다. 한글 자판에서는
  // key가 "ㅜ"로 오므로 물리 키(code)로 본다.
  const openNewMeeting = React.useEffectEvent(() => {
    setNewMeetingOpen(true);
  });
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "KeyN") return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing)
        return;
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.isContentEditable || t.closest("input, textarea, select"))
      )
        return;
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      e.preventDefault();
      openNewMeeting();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // 목록에 없는 최근 본 id를 거르는 것은 다른 창에서 지운 회의까지 덮는 안전망이다
  // (삭제 경로가 저장소에서도 지운다).
  const pool =
    filter === "fav"
      ? (meetings ?? []).filter((m) => m.fav)
      : (() => {
          const byId = new Map((meetings ?? []).map((m) => [m.id, m]));
          return recentIds.flatMap((id) => byId.get(id) ?? []);
        })();
  const filtered = pool.filter(
    (m) =>
      (activeFolder ? m.folderId === activeFolder : true) &&
      (activeTag ? m.tags.some((t) => t.id === activeTag) : true),
  );
  const narrowed = activeFolder !== null || activeTag !== null;
  const emptyText =
    filter === "fav"
      ? narrowed
        ? tr("조건에 맞는 회의가 없습니다.")
        : tr("즐겨찾기한 회의가 없습니다.")
      : narrowed
        ? tr("조건에 맞는 최근 본 회의가 없습니다.")
        : tr("최근 본 회의가 없습니다. 회의를 열면 여기에 표시됩니다.");

  return (
    <nav
      aria-label={tr("주 탐색")}
      className="flex w-[var(--rail-nav)] shrink-0 flex-col overflow-hidden border-r border-border bg-[var(--surface-panel)] px-3 pb-2.5"
    >
      <div className="flex h-[var(--topbar-h)] shrink-0 items-center gap-2 px-1.5">
        <BrandMark size={26} className="block shrink-0" />
        <BrandWordmark className="block w-[118px] text-foreground" />
      </div>

      <div className="flex min-h-0 flex-1 flex-col pb-2">
        <div className="mt-1 mb-2">
          <SearchField
            asButton
            aria-label={tr("검색 (명령 팔레트 열기)")}
            placeholder={tr("회의와 발언 검색")}
            onClick={onOpenSearch}
            shortcut={<Kbd keys={["⌘", "K"]} />}
          />
        </div>
        <NewMeetingItem onClick={() => setNewMeetingOpen(true)} />

        {/* 폴더가 많거나 창이 낮으면 메뉴 전체가 여기서 스크롤된다. 자리가 넉넉하면 회의 목록만 스크롤된다. */}
        <div className="-mx-3 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3">
          <NavSection label={tr("모아 보기")}>
            <div className="flex flex-col gap-0.5">
              <SidebarItem
                icon={<Icon name="bookmark" size={16} />}
                label={tr("저장한 발언")}
                active={!!savedMatch}
                asChild
              >
                <Link to="/saved-utterances" />
              </SidebarItem>
              <SidebarItem
                icon={<Icon name="listChecks" size={16} />}
                label={tr("할 일·결정·약속")}
                active={!!lensMatch}
                asChild
              >
                <Link to="/lenses/action" />
              </SidebarItem>
            </div>
          </NavSection>

          <NavSection label={tr("관리")}>
            <div className="flex flex-col gap-0.5">
              <SidebarItem
                icon={<Icon name="users" size={16} />}
                label={tr("화자 관리")}
                active={!!speakersMatch}
                asChild
              >
                <Link to="/speakers" />
              </SidebarItem>
              <SidebarItem
                icon={<Icon name="settings" size={16} />}
                label={tr("처리 설정")}
                active={!!settingsMatch}
                asChild
              >
                <Link to="/settings" />
              </SidebarItem>
            </div>
          </NavSection>

          <NavSection label={tr("회의록")}>
            <FolderSection
              folders={folders}
              meetings={meetings ?? []}
              // 할 일·화자 관리 같은 화면에서도 폴더 행이 칠해져 있으면 지금 그 폴더를 보고
              // 있는 것처럼 읽힌다.
              value={routeFolder || meetingId ? activeFolder : null}
              onChange={selectFolder}
              allActive={!!allMeetingsMatch}
              onSelectAll={selectAllMeetings}
            />
          </NavSection>

          <div className="h-2.5 shrink-0" />
          <FilterPills value={filter} onChange={onFilter} />
          {tags.length > 0 && (
            <NavSection label={tr("태그")}>
              <TagPills tags={tags} value={activeTag} onChange={setTagFilter} />
            </NavSection>
          )}

          <ul
            className="mt-2 flex min-h-[116px] flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain"
            aria-label={tr("회의 목록")}
            aria-busy={isLoading || undefined}
          >
            {isLoading ? (
              <li
                role="status"
                className="px-2 py-2 text-xs text-[color:var(--text-faint)]"
              >
                {tr("회의를 불러오는 중…")}
              </li>
            ) : isError ? (
              <li className="px-2 py-2 text-xs text-[color:var(--red-text)]">
                {tr("회의 목록을 불러오지 못했습니다.")}
              </li>
            ) : filtered.length === 0 ? (
              <li className="px-2 py-3 text-xs leading-relaxed text-[color:var(--text-faint)]">
                {emptyText}
              </li>
            ) : (
              filtered.map((m) => (
                <li key={m.id}>
                  <SidebarItem
                    label={m.title}
                    sub={m.sub}
                    meta={
                      m.status === "done" ? (
                        m.dur
                      ) : (
                        <MeetingStatusBadge status={m.status} />
                      )
                    }
                    active={meetingId === m.id}
                    asChild
                  >
                    <Link to={`/meetings/${m.id}`} />
                  </SidebarItem>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>

      <div className="-mx-3 shrink-0 border-t border-border px-3 pt-2.5">
        <p className="px-2 text-2xs text-[color:var(--text-faint)]">
          LocalScribe v{__APP_VERSION__}
        </p>
      </div>

      <NewMeetingDialog
        defaultFolderId={activeFolder ?? undefined}
        open={newMeetingOpen}
        onOpenChange={setNewMeetingOpen}
        onCreated={(id) => navigate(`/meetings/${id}`)}
      />
    </nav>
  );
}
