import * as React from "react";
import { Outlet, useNavigate } from "react-router";

import {
  CommandBar,
  type CommandGroup,
  type CommandItem,
} from "@/shared/ui/command-bar";

import { formatClock } from "@/features/meeting/api/mappers";
import { useMeetings } from "@/features/meeting/api/meetings";
import { useFolders } from "@/features/meeting/api/folders";
import { useSearch, type SearchSince } from "@/features/meeting/api/search";
import { useTags } from "@/features/meeting/api/tags";
import { groupSearchHits } from "@/features/meeting/lib/group-search-hits";
import { useSpeakers } from "@/features/speaker/api/speakers";
import { cn } from "@/shared/lib/utils";
import { useProcessingSettings } from "@/features/settings/api/settings";
import { searchIsKeywordOnly } from "@/features/settings/lib/model-readiness";
import type { MeetingFilter } from "@/features/meeting/model/types";
import { Icon } from "@/features/meeting/ui/icons";
import { LeftNav } from "@/features/meeting/ui/left-nav";
import { TopBar } from "@/app/top-bar";
import { tr } from "@/shared/i18n/tr";

const SINCE_OPTIONS: { value: SearchSince; label: string }[] = [
  { value: "7d", label: tr("최근 7일") },
  { value: "30d", label: tr("최근 30일") },
  { value: "year", label: tr("올해") },
];

const facetSelectClass =
  "h-7 max-w-[150px] cursor-pointer rounded-xs border border-border bg-card px-1.5 text-xs text-foreground outline-none hover:border-[color:var(--border-strong)] focus-visible:[box-shadow:var(--focus-ring)]";

function highlight(text: string, q: string): React.ReactNode {
  const clip = (s: string) => (s.length > 52 ? `${s.slice(0, 52)}…` : s);
  if (!q) return clip(text);
  const i = text.indexOf(q);
  if (i < 0) return clip(text);
  const start = Math.max(0, i - 16);
  const slice = (start ? "…" : "") + text.slice(start);
  const j = slice.indexOf(q);
  return (
    <>
      {slice.slice(0, j)}
      <mark className="rounded-[2px] bg-[var(--accent-2)] text-[color:var(--accent-text)]">
        {q}
      </mark>
      {slice.slice(j + q.length, j + q.length + 28)}…
    </>
  );
}

/**
 * 왼쪽에 떠 있는 메뉴(LeftNav), 오른쪽에 위 막대(TopBar)와 화면(<Outlet/>)을 세로로 쌓는다.
 * 화면은 남은 높이를 채우는 flex 항목이어야 한다(`min-h-0 flex-1`).
 * CommandBar는 Radix Dialog Portal이라 배치에 끼지 않는다.
 */
export function AppShell() {
  const navigate = useNavigate();
  const [filter, setFilter] = React.useState<MeetingFilter>("recent");
  const [cmdOpen, setCmdOpen] = React.useState(false);
  const [cmdQuery, setCmdQuery] = React.useState("");

  const [cmdTag, setCmdTag] = React.useState<string | null>(null);
  const [cmdSince, setCmdSince] = React.useState<SearchSince | null>(null);
  const [cmdSpeaker, setCmdSpeaker] = React.useState<string | null>(null);
  const [cmdFolder, setCmdFolder] = React.useState<string | null>(null);

  const { data: meetings } = useMeetings();
  const { data: tags = [] } = useTags();
  const { data: speakers = [] } = useSpeakers();
  const { data: folders = [] } = useFolders();
  const activeCmdTag = tags.some((t) => t.id === cmdTag) ? cmdTag : null;
  const activeSpeaker = speakers.some((s) => s.id === cmdSpeaker)
    ? cmdSpeaker
    : null;
  const activeFolder = folders.some((f) => f.id === cmdFolder)
    ? cmdFolder
    : null;
  const anyFilter = !!(
    activeCmdTag ||
    activeSpeaker ||
    activeFolder ||
    cmdSince
  );
  const {
    data: search,
    isPending: searchPending,
    isError: searchError,
    refetch: refetchSearch,
  } = useSearch(cmdQuery, cmdOpen, {
    tagId: activeCmdTag,
    speakerId: activeSpeaker,
    folderId: activeFolder,
    since: cmdSince,
  });
  // 검색이 왜 키워드로만 도는지 알린다.
  // 임베딩 모델이 없으면 의미 검색이 서지 않는데, 그 말을 안 하면 사용자는 검색이 나빠졌다고 읽는다.
  const { data: settings } = useProcessingSettings();
  const keywordOnly = searchIsKeywordOnly(settings?.modelReadiness);
  const searchDegraded = search?.degraded === true;

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 레일의 검색 필드에는 여는 것만 노출해(토글 아님) 열림/닫힘 소유권은 셸에 남긴다.
  // ⌘K는 셸이 직접 토글한다.
  const openSearch = () => setCmdOpen(true);

  const q = cmdQuery.trim();
  // 같은 제목의 회의("테스트" 둘)를 가를 수 있도록 결과마다 날짜를 붙인다.
  const dateOf = new Map((meetings ?? []).map((m) => [m.id, m.date]));
  // 발언은 회의별 그룹으로 묶는다. 같은 문장을 거르는 이유: 내용이 같은 회의를 여러 번
  // 올리면 같은 문장이 회의 수만큼 반복됐다.
  const grouped = groupSearchHits(search?.hits ?? []);
  const hitGroups: CommandGroup[] = grouped.map((g) => ({
    label: [g.meetingTitle ?? tr("제목 없는 회의"), dateOf.get(g.meetingId)]
      .filter(Boolean)
      .join(" · "),
    items: g.hits.map((h) => ({
      id: `u:${h.meetingId}:${h.utteranceId}`,
      icon: <Icon name="quote" size={15} />,
      title: highlight(h.text, q),
      meta:
        [
          h.speakerName,
          h.alsoIn > 0 ? tr("다른 회의 {0}건에도 같은 발언", h.alsoIn) : null,
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
      trail: formatClock(h.startMs),
    })),
  }));

  // '회의' 그룹은 제목이 질의에 매칭되는 회의다. 발언 그룹으로 이미 나온 회의는
  // 다시 싣지 않는다. 이 그룹에는 태그·폴더 필터만 적용하고, 화자·기간 필터가 걸리면
  // 이 그룹을 만들지 않아 발언 검색 결과만 보인다.
  const meetingItems: CommandItem[] = [];
  const seenMeetings = new Set<string>(grouped.map((g) => g.meetingId));
  const pushMeeting = (id: string, title: string) => {
    if (seenMeetings.has(id)) return;
    seenMeetings.add(id);
    meetingItems.push({
      id: `m:${id}`,
      icon: <Icon name="file" size={15} />,
      title,
      meta: dateOf.get(id),
    });
  };
  if (q && !activeSpeaker && !cmdSince) {
    for (const m of meetings ?? []) {
      if (activeCmdTag && !m.tags.some((t) => t.id === activeCmdTag)) continue;
      if (activeFolder && m.folderId !== activeFolder) continue;
      if (m.title.includes(q)) pushMeeting(m.id, m.title);
    }
  }

  // 발언 검색은 본문만 본다. 이름을 넣으면 그 화자로 거르는 길을 맨 위에 둔다.
  const name = q.normalize("NFC").toLowerCase();
  const speakerItems: CommandItem[] =
    name && !activeSpeaker
      ? speakers
          .filter((s) => s.name.normalize("NFC").toLowerCase().includes(name))
          .slice(0, 5)
          .map((s) => ({
            id: `s:${s.id}`,
            icon: <Icon name="users" size={15} />,
            title: s.name,
            meta: tr("발언 모두 보기"),
          }))
      : [];

  const cmdGroups: CommandGroup[] = [
    { label: tr("화자"), items: speakerItems },
    ...hitGroups,
    { label: tr("제목이 맞는 회의"), items: meetingItems.slice(0, 5) },
  ].filter((g) => g.items.length > 0);

  const clearFilters = () => {
    setCmdTag(null);
    setCmdSince(null);
    setCmdSpeaker(null);
    setCmdFolder(null);
  };

  return (
    <>
      <div className="flex h-screen min-w-[1180px] bg-background text-foreground">
        <LeftNav
          filter={filter}
          onFilter={setFilter}
          onOpenSearch={openSearch}
        />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <TopBar />
          <Outlet />
        </div>

        <CommandBar
          open={cmdOpen}
          onOpenChange={setCmdOpen}
          query={cmdQuery}
          onQueryChange={setCmdQuery}
          facets={
            <>
              <select
                aria-label={tr("날짜")}
                value={cmdSince ?? ""}
                onChange={(e) =>
                  setCmdSince((e.target.value || null) as SearchSince | null)
                }
                className={facetSelectClass}
              >
                <option value="">{tr("모든 날짜")}</option>
                {SINCE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              {speakers.length > 0 && (
                <select
                  aria-label={tr("화자")}
                  value={activeSpeaker ?? ""}
                  onChange={(e) => setCmdSpeaker(e.target.value || null)}
                  className={facetSelectClass}
                >
                  <option value="">{tr("모든 화자")}</option>
                  {speakers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
              {folders.length > 1 && (
                <select
                  aria-label={tr("폴더")}
                  value={activeFolder ?? ""}
                  onChange={(e) => setCmdFolder(e.target.value || null)}
                  className={facetSelectClass}
                >
                  <option value="">{tr("모든 폴더")}</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              )}
              {tags.map((t) => {
                const active = activeCmdTag === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCmdTag(active ? null : t.id)}
                    className={cn(
                      "cursor-pointer rounded-xs px-[9px] py-[3px] text-xs font-medium outline-none transition-colors duration-[80ms] focus-visible:[box-shadow:var(--focus-ring)]",
                      active
                        ? "bg-[var(--accent-bg)] text-[color:var(--accent-text)]"
                        : "text-[color:var(--text-muted)] hover:bg-[var(--surface-hover)]",
                    )}
                  >
                    #{t.name}
                  </button>
                );
              })}
              {anyFilter && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="link-mark ml-auto cursor-pointer rounded-xs text-xs font-medium text-[color:var(--text-link)] outline-none focus-visible:[box-shadow:var(--focus-ring)]"
                >
                  {tr("필터 지우기")}
                </button>
              )}
            </>
          }
          notice={
            keywordOnly
              ? tr(
                  "검색 모델을 다운로드하고 있어 지금은 입력한 단어가 그대로 포함된 발언만 검색합니다. 모델이 준비되면 의미가 비슷한 발언까지 검색합니다.",
                )
              : searchDegraded
                ? tr(
                    "키워드 일치 결과만 표시 중입니다. 의미 기반 검색이 준비되면 결과를 다시 표시합니다.",
                  )
                : undefined
          }
          groups={cmdGroups}
          loading={searchPending}
          error={searchError}
          onRetry={() => void refetchSearch()}
          onSelect={(item) => {
            if (!item.id) return;
            const [kind, mid, uid] = item.id.split(":");
            if (kind === "s") {
              setCmdSpeaker(mid);
              setCmdQuery("");
              return;
            }
            setCmdOpen(false);
            if (kind === "u") navigate(`/meetings/${mid}?u=${uid}`);
            else if (kind === "m") navigate(`/meetings/${mid}`);
          }}
        />
      </div>
    </>
  );
}
