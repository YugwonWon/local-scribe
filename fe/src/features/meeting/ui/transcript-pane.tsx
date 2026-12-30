import * as React from "react";

import { isApiError } from "@/shared/api/client";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { IconButton } from "@/shared/ui/icon-button";
import { Input } from "@/shared/ui/input";
import { SearchField } from "@/shared/ui/search-field";
import { toast } from "@/shared/ui/use-toast";
import { useTranslation } from "react-i18next";
import { useUiLanguage } from "@/shared/i18n";
import { useMeetingShare } from "@/features/share/api/share";
import { formatShareDate } from "@/features/share/lib/dates";
import { Utterance } from "@/shared/ui/utterance";
import {
  useRemoveSavedUtterance,
  useSavedUtteranceIds,
  useSaveUtterance,
} from "@/features/saved-utterance/api/saved-utterances";
import { ShareButton } from "@/features/share/ui/share-button";
import {
  useDeleteMeeting,
  useRenameMeeting,
  useToggleFavorite,
} from "../api/meetings";
import { findMatches, type FindMatch } from "../lib/find-matches";
import { needsReview } from "../lib/needs-review";
import {
  missingParticipants,
  reprocessParticipants,
} from "../lib/participants";
import type { LiveUtterance, Meeting } from "../model/types";
import { Icon } from "./icons";
import { ExportDialog } from "./export-dialog";
import { LiveTranscript } from "./live-transcript";
import { MeetingFolder } from "./meeting-folder";
import { MeetingTags } from "./meeting-tags";
import { ReprocessDialog } from "./reprocess-dialog";
import { ResolveDialog } from "./resolve-dialog";
import { tr, trx } from "@/shared/i18n/tr";

/**
 * TranscriptPane — center pane: meta header, speaker-verify banner,
 * utterances (or the live preview), 찾기 바. Ported from the LocalScribe Design
 * System UI kit.
 */

function TrashMini() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m2 0v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V7M10 11v6M14 11v6" />
    </svg>
  );
}

function renderFindText(
  text: string,
  matches: FindMatch[],
  current: FindMatch | null,
): React.ReactNode {
  if (matches.length === 0) return text;
  const out: React.ReactNode[] = [];
  let at = 0;
  matches.forEach((m, i) => {
    if (m.start > at) out.push(text.slice(at, m.start));
    const isCurrent =
      current != null && current.uid === m.uid && current.start === m.start;
    out.push(
      <mark
        key={i}
        {...(isCurrent ? { "data-find-current": "" } : {})}
        className={cn(
          "rounded-[2px]",
          isCurrent
            ? "bg-[var(--accent-solid)] text-[color:var(--text-on-accent)]"
            : "bg-[var(--accent-2)] text-[color:var(--accent-text)]",
        )}
      >
        {text.slice(m.start, m.end)}
      </mark>,
    );
    at = m.end;
  });
  if (at < text.length) out.push(text.slice(at));
  return out;
}

function MetaItem({
  icon,
  children,
}: {
  icon: React.ComponentProps<typeof Icon>["name"];
  children: React.ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-[5px] whitespace-nowrap">
      <Icon name={icon} size={14} />
      {children}
    </span>
  );
}

function VerifyBanner({
  count,
  missing,
  onResolve,
}: {
  count: number;
  /** 골랐지만 아직 목소리를 찾지 못한 참석자의 이름. */
  missing: string[];
  onResolve: () => void;
}) {
  if (count === 0) return null;
  return (
    <div className="mb-3.5 flex items-center gap-3 rounded-md border border-dashed border-[color:var(--border-strong)] bg-[var(--gray-0)] px-3.5 py-[11px]">
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--gray-2)] text-[color:var(--text-muted)]">
        <Icon name="users" size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-foreground">
          {trx("확인이 필요한 화자가 {0}명 있습니다", count)}
        </div>
        <div className="mt-px text-xs text-[color:var(--text-secondary)]">
          {missing.length > 0
            ? tr(
                "선택한 참석자 중 아직 찾지 못한 사람: {0}",
                missing.join(", "),
              )
            : tr(
                "목소리만으로 누구인지 식별하지 못했습니다. 이름을 지정해 주세요.",
              )}
        </div>
      </div>
      <Button
        variant="primary"
        size="sm"
        iconLeft={<Icon name="check" size={14} strokeWidth={2.4} />}
        onClick={onResolve}
      >
        {tr("화자 확인")}
      </Button>
    </div>
  );
}

function RenameDialog({
  meeting,
  open,
  onOpenChange,
}: {
  meeting: Meeting;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const rename = useRenameMeeting();
  const [title, setTitle] = React.useState(meeting.title);

  // Reset the field to the current title each time the dialog opens
  // (adjust-state-on-prop-change during render — avoids a setState-in-effect).
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setTitle(meeting.title);
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next = title.trim();
    if (!next) return;
    rename.mutate(
      { id: meeting.id, title: next },
      {
        onSuccess: () => {
          toast({ variant: "success", title: tr("회의 이름을 변경했습니다.") });
          onOpenChange(false);
        },
        onError: (err) => {
          toast({
            variant: "error",
            title: tr("이름 변경에 실패했습니다."),
            description: isApiError(err) ? err.message : undefined,
          });
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("회의 이름 변경")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Input
            label={tr("회의 이름")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            autoFocus
          />
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">{tr("취소")}</Button>
            </DialogClose>
            <Button
              type="submit"
              loading={rename.isPending}
              disabled={!title.trim()}
            >
              {tr("변경")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({
  meeting,
  open,
  onOpenChange,
  onDeleted,
}: {
  meeting: Meeting;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const del = useDeleteMeeting();
  const { t } = useTranslation("share");
  const lang = useUiLanguage();
  const share = useMeetingShare(open ? meeting.id : undefined);
  const sharing =
    typeof share.data === "object" && share.data?.status === "active";

  const submit = () => {
    del.mutate(
      { id: meeting.id },
      {
        onSuccess: (data) => {
          toast({ variant: "success", title: tr("회의를 삭제했습니다.") });
          if (data?.share_revoke === "pending" && data.share_expires_at) {
            toast({
              variant: "info",
              title: t("deleteMeeting.pendingToast", {
                date: formatShareDate(data.share_expires_at, lang),
              }),
            });
          }
          onOpenChange(false);
          onDeleted();
        },
        onError: (err) => {
          toast({
            variant: "error",
            title: tr("삭제에 실패했습니다."),
            description: isApiError(err) ? err.message : undefined,
          });
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("회의를 삭제하시겠습니까?")}</DialogTitle>
          <DialogDescription>
            {trx(
              "“{0}” 회의와 전사·화자 연결이 모두 삭제됩니다. 이 작업은 되돌릴 수 없습니다.",
              meeting.title,
            )}
            {sharing && <> {t("deleteMeeting.activeShare")}</>}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost">{tr("취소")}</Button>
          </DialogClose>
          <Button variant="danger" onClick={submit} loading={del.isPending}>
            {tr("삭제")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const FOLLOW_GRACE_MS = 4_000;

type TranscriptPaneProps = {
  meeting: Meeting;
  activeId: string;
  playingId?: string | null;
  playing?: boolean;
  onJump: (uid: string) => void;
  onDeleted: () => void;
  /**
   * 라이브 미리보기 — 실제 전사가 아직(uploaded/processing) 또는 끝내(failed) 없을 때
   * 그 자리를 채운다.
   */
  livePreview?: LiveUtterance[];
};

export function TranscriptPane({
  meeting,
  activeId,
  playingId = null,
  playing = false,
  onJump,
  onDeleted,
  livePreview,
}: TranscriptPaneProps) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const [renameOpen, setRenameOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [resolveOpen, setResolveOpen] = React.useState(false);
  const [reprocessOpen, setReprocessOpen] = React.useState(false);
  const [exportOpen, setExportOpen] = React.useState(false);
  const savedIds = useSavedUtteranceIds(meeting.id);
  const saveUtterance = useSaveUtterance();
  const removeSavedUtterance = useRemoveSavedUtterance();

  const [query, setQuery] = React.useState("");
  // matches는 meeting.utterances에서 파생되는데 전사는 같은 회의가 마운트된 채로도
  // 바뀐다(화자 확정·재처리·요약 재생성이 ["meeting", id]를 무효화한다).
  // 인덱스를 state로 들면 매칭이 줄었을 때 카운터가 "6/2"가 되고 현재
  // 하이라이트는 아무 데도 붙지 않는다.
  const [anchor, setAnchor] = React.useState<FindMatch | null>(null);
  const findInputRef = React.useRef<HTMLInputElement>(null);

  const matches = React.useMemo(
    () => findMatches(meeting.utterances, query),
    [meeting.utterances, query],
  );

  const cursor = React.useMemo(() => {
    if (!anchor) return 0;
    const i = matches.findIndex(
      (m) =>
        m.uid === anchor.uid &&
        m.start === anchor.start &&
        m.end === anchor.end,
    );
    return i >= 0 ? i : 0;
  }, [matches, anchor]);

  const current = matches[cursor] ?? null;

  const matchesByUid = React.useMemo(() => {
    const map = new Map<string, FindMatch[]>();
    for (const m of matches) {
      const list = map.get(m.uid);
      if (list) list.push(m);
      else map.set(m.uid, [m]);
    }
    return map;
  }, [matches]);

  const clearFind = () => {
    setQuery("");
    setAnchor(null);
    findInputRef.current?.focus();
  };

  // 매칭을 훑을 때마다 재생 위치가 튀지 않도록 찾기는 스크롤과 강조만 바꾼다.
  const go = (delta: number) => {
    if (matches.length === 0) return;
    setAnchor(matches[(cursor + delta + matches.length) % matches.length]);
  };

  const onFindKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // IME 조합 중(한글 음절 등)인 키 입력은 후보 확정/선택이지 매칭 이동이 아니다.
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      go(e.shiftKey ? -1 : 1);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      go(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      go(-1);
    } else if (e.key === "Escape") {
      if (query) {
        setQuery("");
        setAnchor(null);
      } else {
        e.currentTarget.blur();
      }
    }
  };

  const favorite = useToggleFavorite();
  const fav = !!meeting.fav;
  const toggleFav = () =>
    favorite.mutate(
      { id: meeting.id, fav: !fav },
      {
        onError: (err) => {
          toast({
            variant: "error",
            title: tr("즐겨찾기 변경에 실패했습니다."),
            description: isApiError(err) ? err.message : undefined,
          });
        },
      },
    );

  const pendingCount = meeting.clusters.filter(needsReview).length;

  // activeId는 원본 발화 id일 수 있다(검색 히트가 병합 블록 중간을 가리킴).
  const activeBlockId = activeId
    ? (meeting.utterances.find((u) => u.sources.some((s) => s.id === activeId))
        ?.id ?? "")
    : "";

  // Utterance-jump: reveal the active utterance when it changes. Focus follows a
  // same-meeting jump so keyboard/SR users land where the jump went. setTimeout은
  // ⌘K 팔레트의 포커스 복귀와 경쟁하는 우회다.
  const prevRef = React.useRef<{ mid: string; uid: string } | null>(null);
  React.useEffect(() => {
    const el = scrollRef.current?.querySelector<HTMLElement>(
      `[data-uid="${activeBlockId}"]`,
    );
    const prev = prevRef.current;
    prevRef.current = { mid: meeting.id, uid: activeId };
    if (!el) return;
    el.scrollIntoView?.({ block: "nearest" });
    if (prev && prev.mid === meeting.id && prev.uid !== activeId) {
      const t = window.setTimeout(() => el.focus({ preventScroll: true }), 0);
      return () => window.clearTimeout(t);
    }
  }, [activeId, activeBlockId, meeting.id]);

  // 프로그램 스크롤은 wheel/touch/키 입력을 내지 않으므로 그것들만 사용자
  // 조작으로 본다.
  const userScrollAtRef = React.useRef(-Infinity);
  const markUserScroll = () => {
    userScrollAtRef.current = Date.now();
  };
  React.useEffect(() => {
    if (!playing || !playingId) return;
    if (Date.now() - userScrollAtRef.current < FOLLOW_GRACE_MS) return;
    scrollRef.current
      ?.querySelector<HTMLElement>(`[data-uid="${playingId}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [playing, playingId]);

  React.useEffect(() => {
    scrollRef.current
      ?.querySelector<HTMLElement>("[data-find-current]")
      ?.scrollIntoView({ block: "center" });
  }, [cursor, matches]);

  // 모달이 열려 있을 때 ⌘F를 가로채면 Radix 포커스 트랩이 focus()를 되뺏어가며
  // 싸우므로, 그땐 브라우저 기본 찾기에 양보한다. role="dialog" + data-state는 Radix가 항상 세우는 공개 계약이다.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "f") return;
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      e.preventDefault();
      findInputRef.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--surface-card)]">
      <div className="shrink-0 px-8 pt-5 pb-3">
        <div className="mb-[11px] flex items-center gap-2">
          <h1 className="min-w-0 truncate text-h1 font-bold tracking-[-0.02em] text-foreground">
            {meeting.title}
          </h1>
          <IconButton
            label={fav ? tr("즐겨찾기 해제") : tr("즐겨찾기")}
            size="sm"
            pressed={fav}
            onClick={toggleFav}
            className="aria-pressed:bg-transparent"
          >
            <Icon
              name="star"
              size={17}
              fill={fav ? "var(--star)" : "none"}
              stroke={fav ? "var(--star-line)" : "currentColor"}
            />
          </IconButton>
          <IconButton
            label={tr("이름 변경")}
            size="sm"
            onClick={() => setRenameOpen(true)}
          >
            <Icon name="pencil" size={16} />
          </IconButton>
          {meeting.status === "done" && (
            <IconButton
              label={tr("내보내기")}
              size="sm"
              onClick={() => setExportOpen(true)}
            >
              <Icon name="download" size={16} />
            </IconButton>
          )}
          <ShareButton meeting={meeting} />
          {/* 재처리와 삭제는 드물고 되돌리기 어려워 편집 옆에 두지 않는다 */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton label={tr("더보기")} size="sm">
                <Icon name="more" size={16} />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="max-w-80">
              {meeting.files[0] && (
                <>
                  <DropdownMenuLabel title={meeting.files[0].name}>
                    <span className="block">{tr("원본 파일")}</span>
                    <span className="block truncate text-[color:var(--text-secondary)]">
                      {meeting.files[0].name}
                    </span>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                </>
              )}
              {/* 마이크를 못 연 실패는 재처리할 파일이 없다 */}
              {(meeting.status === "done" ||
                (meeting.status === "failed" &&
                  meeting.error?.code !== "audio_device_failed")) && (
                <DropdownMenuItem onSelect={() => setReprocessOpen(true)}>
                  {/* 요약 다시 만들기(sparkles)와 비용이 전혀 달라 같은 화살표를 쓰지 않는다 */}
                  <Icon name="waveform" size={14} />
                  {tr("회의 재처리")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setDeleteOpen(true)}
              >
                <TrashMini />
                {tr("삭제")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="flex items-center gap-3.5 text-xs text-[color:var(--text-muted)]">
          <MeetingFolder meetingId={meeting.id} folderId={meeting.folderId} />
          <MetaItem icon="calendar">{meeting.timeRange}</MetaItem>
          <MetaItem icon="clock">{meeting.dur}</MetaItem>
          <MetaItem icon="users">
            {trx("참석자 {0}명", meeting.attendees.length)}
          </MetaItem>
        </div>
        <div className="mt-2.5">
          <MeetingTags
            meetingId={meeting.id}
            tags={meeting.tags}
            suggestions={meeting.tagSuggestions}
          />
        </div>
      </div>

      <div
        ref={scrollRef}
        data-slot="transcript-scroll"
        onWheel={markUserScroll}
        onTouchMove={markUserScroll}
        onKeyDown={markUserScroll}
        className="min-h-0 flex-1 overflow-y-auto border-t border-[color:var(--border-subtle)] px-6 pt-3 pb-6"
      >
        <VerifyBanner
          count={pendingCount}
          missing={missingParticipants(meeting).map((p) => p.name)}
          onResolve={() => setResolveOpen(true)}
        />
        {meeting.utterances.length === 0 &&
        livePreview &&
        livePreview.length > 0 ? (
          <LiveTranscript
            items={livePreview}
            readOnly
            className="min-h-[240px]"
          />
        ) : null}
        {/* 마이크 권한이 없으면 macOS는 오류 없이 무음을 준다. 빈 화면만 보이면 이유를 알 수 없다. */}
        {meeting.utterances.length === 0 && meeting.status === "done" ? (
          <div className="mx-auto mt-16 max-w-[440px] text-center text-sm leading-relaxed text-[color:var(--text-muted)]">
            <p className="font-semibold text-[color:var(--text-secondary)]">
              {tr("녹음에서 말소리를 찾지 못했습니다")}
            </p>
            <p className="mt-2">
              {tr(
                "녹음 파일에 소리가 있는지 확인해 주세요. LocalScribe로 녹음했다면 시스템 설정 → 개인정보 보호 및 보안 → 마이크에서 LocalScribe가 켜져 있는지 확인해 주세요.",
              )}
            </p>
          </div>
        ) : null}
        {/* role="log"는 암묵적으로 aria-live="polite"라 <mark>가 매 키 입력마다
        들고 나면 스크린리더가 타이핑 중 매칭 본문을 계속 읽는다 — 찾기용
        하이라이트는 아래 role="status" 카운터로 따로 안내하므로 여기는 끈다. */}
        <div
          className="flex flex-col gap-px"
          role="log"
          aria-label={tr("회의 전사")}
          aria-live="off"
        >
          {meeting.utterances.map((u) => {
            const failed = u.status === "transcribe_failed";
            return (
              <Utterance
                key={u.id}
                data-uid={u.id}
                tabIndex={-1}
                speaker={meeting.speakers[u.spk].tint}
                name={meeting.speakers[u.spk].name}
                time={u.t}
                active={activeBlockId === u.id}
                playing={playingId === u.id}
                quoted={u.quoted}
                placeholder={failed}
                onJump={() => onJump(u.id)}
                saved={savedIds.data?.has(u.sources[0]?.id ?? "")}
                savePending={
                  saveUtterance.isPending || removeSavedUtterance.isPending
                }
                onSaveToggle={() => {
                  const utteranceId = u.sources[0]?.id;
                  if (!utteranceId) return;
                  const options = {
                    onError: () => {
                      toast({
                        variant: "error",
                        title: tr("저장한 발언을 변경하지 못했습니다."),
                      });
                    },
                  };
                  if (savedIds.data?.has(utteranceId))
                    removeSavedUtterance.mutate(
                      { id: utteranceId, utteranceId },
                      options,
                    );
                  else
                    saveUtterance.mutate(
                      { utteranceId, text: u.text },
                      options,
                    );
                }}
              >
                {failed
                  ? tr("전사하지 못한 구간입니다")
                  : renderFindText(
                      u.text,
                      matchesByUid.get(u.id) ?? [],
                      current,
                    )}
              </Utterance>
            );
          })}
        </div>
      </div>

      {/* 찾기 바 — 회의 내 인라인 검색(브라우저 Ctrl+F 위치·조작감) */}
      <div className="flex shrink-0 items-center gap-1.5 border-t border-[color:var(--border-subtle)] bg-[var(--surface-card)] px-8 py-2">
        <SearchField
          ref={findInputRef}
          className="max-w-[320px] flex-1"
          placeholder={tr("이 회의에서 찾기")}
          value={query}
          onChange={(e) => {
            const next = e.target.value;
            setQuery(next);
            // 질의를 백스페이스로 다 지웠을 때도 앵커를 초기화한다 — 안 하면
            // 같은 단어를 다시 쳤을 때 1/n이 아니라 이전 위치에서 재개된다.
            if (!next.trim()) setAnchor(null);
          }}
          onKeyDown={onFindKeyDown}
        />
        {/* 첫 값("1/3"·"결과 없음")도 스크린리더에 안내되려면 span 자체는
        질의 유무와 무관하게 항상 마운트돼 있어야 한다 — 그래야 내용 채움이
        "삽입"이 아니라 "변경"으로 잡혀 안정적으로 읽힌다. 이동 버튼은 질의가
        있을 때만 의미가 있으므로 지금처럼 조건부로 둔다. */}
        <span
          role="status"
          aria-live="polite"
          className="px-1 text-xs whitespace-nowrap text-[color:var(--text-muted)] tabular-nums"
        >
          {query.trim()
            ? matches.length
              ? `${cursor + 1}/${matches.length}`
              : tr("결과 없음")
            : ""}
        </span>
        {query.trim() ? (
          <>
            <IconButton
              label={tr("이전 결과")}
              size="sm"
              disabled={matches.length === 0}
              onClick={() => go(-1)}
            >
              <Icon name="chevUp" size={16} />
            </IconButton>
            <IconButton
              label={tr("다음 결과")}
              size="sm"
              disabled={matches.length === 0}
              onClick={() => go(1)}
            >
              <Icon name="chevDown" size={16} />
            </IconButton>
            <IconButton label={tr("찾기 지우기")} size="sm" onClick={clearFind}>
              <Icon name="x" size={16} />
            </IconButton>
          </>
        ) : null}
      </div>

      <RenameDialog
        meeting={meeting}
        open={renameOpen}
        onOpenChange={setRenameOpen}
      />
      <DeleteDialog
        meeting={meeting}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onDeleted={onDeleted}
      />
      <ResolveDialog
        meeting={meeting}
        open={resolveOpen}
        onOpenChange={setResolveOpen}
      />
      <ReprocessDialog
        open={reprocessOpen}
        onOpenChange={setReprocessOpen}
        meeting={{ id: meeting.id, title: meeting.title }}
        initialParticipants={reprocessParticipants(meeting)}
      />
      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        meeting={meeting}
      />
    </main>
  );
}
