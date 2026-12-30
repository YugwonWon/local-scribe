import type { MessageBoxOptions } from "electron";
import type { JournalStep, RestoreJournal } from "../services/postgres/restore-journal";
import type { SnapshotInfo, SnapshotManifest } from "../services/postgres/snapshot";
import { tr } from "../i18n/tr";

/**
 * 되돌리기의 정책과 문구. 대화상자를 띄우는 것은 main.ts다.
 * 한국어 라벨은 취소로 인식되지 않아 `cancelId`가 없으면 Escape가 파괴적 선택을 고를 수 있다.
 */

export function restoreMenuEnabled(s: { external: boolean; restorable: readonly SnapshotInfo[]; journalPresent: boolean }): boolean {
  return !s.external && !s.journalPresent && s.restorable.length > 0;
}

export function versionOfBuild(build: string | null): string | null {
  return build === null ? null : build.split("+")[0];
}

export function snapshotLine(m: SnapshotManifest, fmt: (iso: string) => string): string {
  const from = versionOfBuild(m.fromBuild) ?? tr("이전 판");
  const line = tr("{0} → {1} 업데이트 직전 · {2}", from, versionOfBuild(m.toBuild) ?? "", fmt(m.createdAt));
  return m.clusterState === "shut down" ? line : `${line} ${tr("(비정상 종료 뒤의 상태)")}`;
}

export function confirmRestoreDialog(
  snaps: readonly SnapshotInfo[],
  fmt: (iso: string) => string,
): { options: MessageBoxOptions; choices: (string | null)[] } {
  const buttons = [...snaps.map((s) => tr("{0} 상태로 되돌리고 다시 시작", fmt(s.manifest.createdAt))), tr("취소")];
  return {
    options: {
      type: "warning",
      message: tr("업데이트 전으로 되돌리시겠습니까?"),
      detail: [
        ...snaps.map((s) => `• ${snapshotLine(s.manifest, fmt)}`),
        "",
        tr("그 뒤에 만든 회의와 바꾼 설정은 지우지 않고 data.replaced-… 폴더로 옮겨 보관합니다. 마이크 권한과 모델은 그대로 유지됩니다. 앱이 다시 시작됩니다."),
      ].join("\n"),
      buttons,
      defaultId: buttons.length - 1,
      cancelId: buttons.length - 1,
      noLink: true,
    },
    choices: [...snaps.map((s) => s.id), null],
  };
}

export type HoldChoice = "quit" | "continue";

export function holdDialog(
  h: { journal: RestoreJournal; snapshot: SnapshotInfo | null; replacedDir: string },
  fmt: (iso: string) => string,
): { options: MessageBoxOptions; choices: HoldChoice[] } {
  const when = fmt(h.journal.completedAt ?? h.journal.requestedAt);
  const prev = versionOfBuild(h.snapshot?.manifest.fromBuild ?? null);
  return {
    options: {
      type: "info",
      message:
        h.snapshot === null
          ? tr("{0}에 업데이트 전 데이터로 되돌렸습니다.", when)
          : tr("{0}에 업데이트 전 데이터({1} 상태)로 되돌렸습니다.", when, fmt(h.snapshot.manifest.createdAt)),
      detail: [
        tr("그 뒤 이전 판에서 쓴 내용은 현재 데이터에 그대로 있습니다."),
        tr("되돌리기 전 데이터는 {0}에 있습니다.", h.replacedDir),
        "",
        prev === null
          ? tr("업데이트 전에 쓰던 판을 쓰려면 앱을 종료하고 그 판을 설치하세요. 이 판으로 계속하면 데이터를 다시 업데이트합니다.")
          : tr("이전 판({0})을 쓰려면 앱을 종료하고 그 판을 설치하세요. 이 판으로 계속하면 데이터를 다시 업데이트합니다.", prev),
      ].join("\n"),
      buttons: [tr("종료"), tr("이 판으로 계속")],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    },
    choices: ["quit", "continue"],
  };
}

const STEPS: readonly JournalStep[] = ["requested", "staged", "moved-aside", "hold"];

/** 실측용 `LOCALSCRIBE_RESTORE_PAUSE_AFTER_STEP`. */
export function parsePauseStep(v: string | undefined): JournalStep | null {
  return v !== undefined && (STEPS as readonly string[]).includes(v) ? (v as JournalStep) : null;
}

/**
 * 데이터 가드의 파일 I/O를 종료 흐름이 기다리게 한다 (종료와의 관계). 감독자가 없으면 stopServices가 곧바로
 * 끝나 `/bin/cp`가 Electron 뒤에 남는다. 대화상자(보류)는 넣지 않는다 — 종료가 사람의 선택을 기다리면 순환이다.
 *
 * 종료의 서비스 정지를 가드 I/O가 끝난 **뒤에** 부른다. app/service-lifecycle.ts의 stopServices가 이것으로 감싼다 —
 * 배선을 테스트하려고 뺐다.
 */
export async function afterIo<T>(io: { settled(): Promise<void> }, stop: () => Promise<T>): Promise<T> {
  await io.settled();
  return stop();
}

export function createIoTracker(): { track<T>(p: Promise<T>): Promise<T>; settled(): Promise<void> } {
  const pending = new Set<Promise<unknown>>();
  return {
    track<T>(p: Promise<T>): Promise<T> {
      const tracked = p.catch(() => undefined);
      pending.add(tracked);
      void tracked.finally(() => pending.delete(tracked));
      return p;
    },
    async settled(): Promise<void> {
      while (pending.size > 0) await Promise.allSettled([...pending]);
    },
  };
}
