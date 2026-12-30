import { Link, useMatch } from "react-router";

import { useFolders } from "@/features/meeting/api/folders";
import { useMeetings } from "@/features/meeting/api/meetings";
import { useProcessingSettings } from "@/features/settings/api/settings";
import {
  downloadingNow,
  modelProgressLabel,
} from "@/features/settings/lib/model-readiness";
import { ThemeMenu } from "@/features/theme/ui/theme-menu";
import { cn } from "@/shared/lib/utils";
import { tr } from "@/shared/i18n/tr";

/** [묶음, 지금 화면]. 묶음 이름은 왼쪽 메뉴의 묶음 이름과 같다. */
function useCrumbs(): [string, string] {
  const meetingId = useMatch("/meetings/:meetingId")?.params.meetingId;
  const folderId = useMatch("/folders/:folderId")?.params.folderId;
  const lens = useMatch("/lenses/:kind");
  const saved = useMatch("/saved-utterances");
  const speakers = useMatch("/speakers");
  const settings = useMatch("/settings");
  const { data: meetings } = useMeetings();
  const { data: folders } = useFolders();

  if (meetingId)
    return [
      tr("회의록"),
      meetings?.find((m) => m.id === meetingId)?.title ?? tr("회의"),
    ];
  if (folderId)
    return [
      tr("회의록"),
      folders?.find((f) => f.id === folderId)?.name ?? tr("폴더"),
    ];
  if (lens) return [tr("모아 보기"), tr("할 일·결정·약속")];
  if (saved) return [tr("모아 보기"), tr("저장한 발언")];
  if (speakers) return [tr("관리"), tr("화자 관리")];
  if (settings) return [tr("관리"), tr("처리 설정")];
  return [tr("회의록"), tr("전체 회의")];
}

type Status = { tone: "ok" | "busy" | "down"; label: string };

const TONE: Record<Status["tone"], string> = {
  ok: "bg-success",
  busy: "bg-warning animate-pulse motion-reduce:animate-none",
  down: "bg-danger",
};

/** 연결이 끊겼는지, 모델을 받는 중인지, 둘 다 아니면 처리가 기기 안에서 된다는 사실을 보인다. */
function useEngineStatus(): Status | null {
  const { data, isError, dataUpdatedAt } = useProcessingSettings();
  if (isError) return { tone: "down", label: tr("처리 서비스 연결 안 됨") };
  if (!data) return null;
  const [entry] = downloadingNow(data.modelReadiness, dataUpdatedAt);
  if (entry) {
    return {
      tone: "busy",
      label: tr("다운로드 중 · {0}", modelProgressLabel(entry)),
    };
  }
  return { tone: "ok", label: tr("온디바이스 처리") };
}

/** 위쪽 막대 — 현재 위치, 처리 상태, 화면 테마. */
export function TopBar() {
  const [group, page] = useCrumbs();
  const status = useEngineStatus();

  return (
    <header className="flex h-[var(--topbar-h)] shrink-0 items-center gap-3 border-b border-border bg-card pr-4 pl-8">
      <nav
        aria-label={tr("현재 위치")}
        className="flex min-w-0 flex-1 items-center gap-2 text-sm text-[color:var(--text-muted)]"
      >
        <span className="shrink-0">{group}</span>
        <span aria-hidden="true" className="text-[color:var(--border-strong)]">
          /
        </span>
        <b className="truncate font-semibold text-foreground">{page}</b>
      </nav>
      <div className="flex shrink-0 items-center gap-1">
        {status ? (
          <Link
            to="/settings"
            title={tr("처리 설정 열기")}
            className="inline-flex h-8 max-w-[360px] items-center gap-2 rounded-sm px-2.5 text-sm font-medium text-[color:var(--text-secondary)] no-underline outline-none transition-colors duration-[80ms] hover:bg-accent focus-visible:[box-shadow:var(--focus-ring)]"
          >
            <span
              aria-hidden="true"
              className={cn("size-2 shrink-0 rounded-full", TONE[status.tone])}
            />
            <span className="truncate">{status.label}</span>
          </Link>
        ) : null}
        <ThemeMenu />
      </div>
    </header>
  );
}
