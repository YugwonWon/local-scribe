import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import type { App, MessageBoxOptions } from "electron";
import { tr } from "../i18n/tr";

/**
 * 응용 프로그램 폴더 밖에서 켠 앱을 그 폴더에 설치하거나, 이미 있는 LocalScribe를 이 앱으로 바꾼다.
 *
 * 받은 파일(dmg·다운로드 폴더)에서 바로 실행하면 응용 프로그램에 실행 아이콘이 없고, dmg를 꺼내면 앱도 사라진다.
 * Finder로 끌어다 놓는 설치는 LocalScribe가 켜져 있으면 거절되는데, 창을 닫아도 앱은 계속 켜져 있어서 업데이트할 때
 * 자주 걸린다. 여기서는 켜져 있는 앱을 끝내고 바꾼 뒤 다시 켠다.
 *
 * 옮기고 새 자리에서 다시 켜는 일은 Electron의 `app.moveToApplicationsFolder`가 한다. 데이터(userData)는 앱 밖에
 * 있어 건드리지 않는다.
 */

/** "다시 묻지 않기"를 고른 기록. 처음 설치할 때만 본다. 지우면 다시 묻는다. */
export const DECLINED_FILE = "install-declined";

/** 끝나기를 기다리다가 사용자에게 다시 묻는 간격. 분석을 안전하게 멈추는 데는 1분을 넘길 수 있다. */
export const ASK_AGAIN_MS = 60_000;
const POLL_MS = 200;
/** 방금 끝난 앱이 macOS의 실행 중 목록에서 빠지기를 기다리는 횟수 */
const BUSY_TRIES = 50;

const APPLICATIONS = "/Applications";
const EXECUTABLE = /^(.+\.app)\/Contents\/MacOS\/LocalScribe$/;

/** 다른 자리에 있는 LocalScribe.app. 버전을 읽지 못하면 null */
export interface OtherCopy {
  version: string | null;
}
export interface RunningCopy extends OtherCopy {
  pid: number;
}
export type MoveResult = "moved" | "busy" | "canceled";
/** start: 이 자리에서 켠다 · moved: 이 앱은 곧 끝나고 새 자리에서 켜진다 · quit: 바꾼 것 없이 끝낸다 */
export type InstallOutcome = "start" | "moved" | "quit";

export interface InstallOfferDeps {
  userData: string;
  version: string;
  /** 같은 데이터로 켜진 앱이 이것뿐인가 (requestSingleInstanceLock) */
  alone: boolean;
  installed(): OtherCopy | null;
  running(): RunningCopy | null;
  ask(options: MessageBoxOptions): Promise<{ response: number; checkboxChecked: boolean }>;
  requestQuit(copy: RunningCopy): void;
  alive(pid: number): boolean;
  /** 끝난 앱의 잠금을 이어받는다. 바꾸는 동안 옛 앱이 다시 켜지지 않는다. */
  claim(): boolean;
  move(): MoveResult;
  sleep(ms: number): Promise<void>;
  log(line: string): void;
}

const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split(".").map((n) => Number.parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

const firstInstall = (): MessageBoxOptions => ({
  type: "question",
  buttons: [tr("설치"), tr("나중에")],
  defaultId: 0,
  cancelId: 1,
  message: tr("LocalScribe를 응용 프로그램 폴더에 설치하시겠습니까?"),
  detail: tr("설치하면 응용 프로그램에서 LocalScribe 아이콘으로 실행할 수 있습니다."),
  checkboxLabel: tr("다시 묻지 않기"),
});

function replaceQuestion(mine: string, old: string | null, running: boolean): MessageBoxOptions {
  const order = old === null ? 1 : compareVersions(mine, old);
  const [swap, quitAndSwap] =
    order === 0
      ? [tr("이 앱으로 바꾼 뒤 다시 켭니다."), tr("실행 중인 LocalScribe를 종료하고 이 앱으로 바꾼 뒤 다시 켭니다.")]
      : old === null
        ? [tr("설치된 앱을 {0} 버전으로 바꾼 뒤 다시 켭니다.", mine), tr("실행 중인 LocalScribe를 종료하고 설치된 앱을 {0} 버전으로 바꾼 뒤 다시 켭니다.", mine)]
        : [tr("{0} 버전을 {1} 버전으로 바꾼 뒤 다시 켭니다.", old, mine), tr("실행 중인 LocalScribe를 종료하고 {0} 버전을 {1} 버전으로 바꾼 뒤 다시 켭니다.", old, mine)];
  const steps = running ? quitAndSwap : swap;
  const kept = tr("저장한 회의록은 그대로 유지됩니다.");
  const base = { type: "question" as const, defaultId: 0, cancelId: 1 };
  if (order > 0) {
    return { ...base, buttons: [tr("업데이트"), tr("취소")], message: tr("LocalScribe를 {0} 버전으로 업데이트하시겠습니까?", mine), detail: `${steps} ${kept}` };
  }
  if (order === 0) {
    return { ...base, buttons: [tr("다시 설치"), tr("취소")], message: tr("LocalScribe를 다시 설치하시겠습니까?"), detail: [tr("같은 {0} 버전이 이미 있습니다.", mine), steps, kept].join(" ") };
  }
  return {
    ...base,
    type: "warning",
    defaultId: 1,
    buttons: [tr("이전 버전으로 바꾸기"), tr("취소")],
    message: tr("더 새로운 LocalScribe가 이미 있습니다"),
    detail: [steps, tr("새 버전에서 저장한 회의록을 이전 버전에서는 열지 못할 수 있습니다.")].join(" "),
  };
}

/** 켜져 있는 앱이 스스로 끝나기를 기다린다. 녹음이나 분석 중이면 그 앱이 먼저 사용자에게 묻는다. */
async function stopRunning(deps: InstallOfferDeps, copy: RunningCopy): Promise<boolean> {
  try {
    deps.requestQuit(copy);
  } catch (e) {
    // 그사이 끝났으면 아래에서 바로 지나간다.
    deps.log(`실행 중인 LocalScribe에 종료를 부탁하지 못했다 — ${reasonOf(e)}`);
  }
  for (;;) {
    for (let waited = 0; waited < ASK_AGAIN_MS; waited += POLL_MS) {
      if (!deps.alive(copy.pid) && deps.claim()) return true;
      await deps.sleep(POLL_MS);
    }
    const { response } = await deps.ask({
      type: "question",
      buttons: [tr("계속 기다리기"), tr("취소")],
      defaultId: 0,
      cancelId: 1,
      message: tr("실행 중인 LocalScribe가 아직 종료되지 않았습니다"),
      detail: tr("LocalScribe 창에 종료를 묻는 질문이 있으면 먼저 답해 주세요. 질문이 없으면 하던 작업이 끝난 뒤 LocalScribe에서 ⌘Q를 누르면 이어서 바꿉니다."),
    });
    if (response !== 0) return false;
  }
}

/** 못 옮기면 이유를 던진다. 사용자가 암호 창을 닫으면 false */
async function move(deps: InstallOfferDeps): Promise<boolean> {
  for (let tries = 0; tries < BUSY_TRIES; tries++) {
    const result = deps.move();
    if (result !== "busy") return result === "moved";
    await deps.sleep(POLL_MS);
  }
  throw new Error(tr("응용 프로그램 폴더의 LocalScribe가 실행 중입니다."));
}

async function showFailure(deps: InstallOfferDeps, e: unknown, next = ""): Promise<void> {
  deps.log(`응용 프로그램 폴더에 설치하지 못했다 — ${reasonOf(e)}`);
  await deps.ask({
    type: "warning",
    buttons: [tr("확인")],
    message: tr("응용 프로그램 폴더에 설치하지 못했습니다"),
    detail: `${[tr("Finder에서 LocalScribe 아이콘을 응용 프로그램 폴더로 끌어다 놓으면 직접 설치할 수 있습니다."), next].filter(Boolean).join(" ")}\n\n${reasonOf(e)}`,
  });
}

async function installFirst(deps: InstallOfferDeps): Promise<InstallOutcome> {
  const declined = path.join(deps.userData, DECLINED_FILE);
  if (fs.existsSync(declined)) return "start";
  const { response, checkboxChecked } = await deps.ask(firstInstall());
  if (response !== 0) {
    if (!checkboxChecked) return "start";
    try {
      fs.mkdirSync(deps.userData, { recursive: true });
      fs.writeFileSync(declined, "");
    } catch (e) {
      deps.log(`설치를 다시 묻지 않는다는 기록을 남기지 못했다 — ${reasonOf(e)}`);
    }
    return "start";
  }
  try {
    if (await move(deps)) return "moved";
  } catch (e) {
    await showFailure(deps, e, tr("지금은 이 위치에서 실행합니다."));
  }
  return "start";
}

/**
 * 바꾸지 않으면 이 앱도 켜지 않는다 — 새 버전이 데이터를 새 형식으로 바꾸고 나면 응용 프로그램 폴더에 남은
 * 옛 버전이 그 데이터를 열지 못한다.
 */
async function replaceExisting(deps: InstallOfferDeps, old: OtherCopy, running: RunningCopy | null): Promise<InstallOutcome> {
  if ((await deps.ask(replaceQuestion(deps.version, old.version, running !== null))).response !== 0) return "quit";
  if (running !== null && !(await stopRunning(deps, running))) return "quit";
  try {
    if (await move(deps)) return "moved";
  } catch (e) {
    await showFailure(deps, e, "");
  }
  return "quit";
}

/** 응용 프로그램 폴더 밖에서 켠 앱만 부른다. */
export async function offerInstall(deps: InstallOfferDeps): Promise<InstallOutcome> {
  const running = deps.alone ? null : deps.running();
  // 같은 데이터를 쓰는 것이 LocalScribe.app이 아니다(개발 중인 앱). 끝내지 않고 물러난다.
  if (!deps.alone && running === null) return "quit";
  const old = deps.installed() ?? running;
  return old === null ? installFirst(deps) : replaceExisting(deps, old, running);
}

/** 앱에 든 build-info.json(scripts/package.mjs)의 버전 */
function versionOf(bundle: string): string | null {
  try {
    const info: unknown = JSON.parse(fs.readFileSync(path.join(bundle, "Contents", "Resources", "build-info.json"), "utf8"));
    const version = (info as { version?: unknown } | null)?.version;
    return typeof version === "string" ? version : null;
  } catch {
    return null;
  }
}

export function installedCopy(applications = APPLICATIONS): OtherCopy | null {
  const bundle = path.join(applications, "LocalScribe.app");
  return fs.existsSync(bundle) ? { version: versionOf(bundle) } : null;
}

const executableOf = (pid: number) => execFileSync("/bin/ps", ["-o", "comm=", "-p", String(pid)], { encoding: "utf8", timeout: 5_000 }).trim();

/** userData의 잠금(Chromium의 `SingletonLock` → `호스트-pid`)을 쥔 LocalScribe.app. 다른 프로그램이면 null */
export function runningCopy(userData: string, executable: (pid: number) => string = executableOf): RunningCopy | null {
  try {
    const pid = Number(/-(\d+)$/.exec(fs.readlinkSync(path.join(userData, "SingletonLock")))?.[1]);
    const bundle = EXECUTABLE.exec(executable(pid))?.[1];
    return bundle === undefined ? null : { pid, version: versionOf(bundle) };
  } catch {
    return null;
  }
}

/** 새 버전이 켜져 있는 앱에 보내는 종료 부탁. `second-instance`의 additionalData로 전해진다. */
export const QUIT_REQUEST = { quitForInstall: true } as const;
export const isQuitRequest = (note: unknown): boolean =>
  typeof note === "object" && note !== null && (note as { quitForInstall?: unknown }).quitForInstall === true;

/**
 * 1.0.0부터 종료 부탁을 알아듣는다. 그 전 버전에는 SIGTERM을 보낸다 — Electron이 첫 SIGTERM을 ⌘Q와 같은 종료로 잇는다.
 * 두 번째부터는 마무리 없이 끝나므로 부탁을 쓸 수 있으면 부탁을 쓴다(녹음 중이라 취소한 뒤 다시 업데이트하는 경우).
 */
export function askToQuit(copy: RunningCopy, claim: (note: typeof QUIT_REQUEST) => unknown, kill: (pid: number) => void): void {
  if (copy.version !== null && compareVersions(copy.version, "1.0.0") >= 0) claim(QUIT_REQUEST);
  else kill(copy.pid);
}

export function moveToApplications(app: Pick<App, "moveToApplicationsFolder">): MoveResult {
  let busy = false;
  const moved = app.moveToApplicationsFolder({
    conflictHandler: (type) => {
      // 기본 동작은 켜져 있는 옛 앱을 앞으로 보내고 이 앱을 끝내는 것이다.
      busy = type === "existsAndRunning";
      return !busy;
    },
  });
  if (moved) return "moved";
  return busy ? "busy" : "canceled";
}
