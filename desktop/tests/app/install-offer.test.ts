import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ASK_AGAIN_MS,
  askToQuit,
  DECLINED_FILE,
  installedCopy,
  isQuitRequest,
  moveToApplications,
  offerInstall,
  QUIT_REQUEST,
  runningCopy,
  type InstallOfferDeps,
} from "../../src/app/install-offer";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "install-offer-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** 차례로 누르는 단추의 번호. 다 쓰면 마지막 것을 되풀이한다. */
function setup(over: Partial<InstallOfferDeps> = {}, ...answers: { response: number; checkboxChecked?: boolean }[]) {
  const said: { message: string; detail: string; buttons: string[]; defaultId?: number }[] = [];
  let slept = 0;
  const deps = {
    userData: path.join(dir, "data"),
    version: "0.2.0",
    alone: true,
    installed: () => null,
    running: () => null,
    ask: vi.fn<InstallOfferDeps["ask"]>((o) => {
      said.push({ message: o.message, detail: o.detail ?? "", buttons: o.buttons ?? [], defaultId: o.defaultId });
      const a = answers[Math.min(said.length, answers.length) - 1] ?? { response: 0 };
      return Promise.resolve({ checkboxChecked: false, ...a });
    }),
    requestQuit: vi.fn<InstallOfferDeps["requestQuit"]>(),
    alive: vi.fn<InstallOfferDeps["alive"]>(() => false),
    claim: vi.fn<InstallOfferDeps["claim"]>(() => true),
    move: vi.fn<InstallOfferDeps["move"]>(() => "moved"),
    sleep: (ms: number) => {
      slept += ms;
      return Promise.resolve();
    },
    log: vi.fn(),
    ...over,
  };
  return { deps, said, slept: () => slept, run: () => offerInstall(deps) };
}
const later = { response: 1 };

describe("처음 설치", () => {
  it("설치를 누르면 옮기고 이 앱은 더 켜지 않는다", async () => {
    const { deps, said, run } = setup();
    expect(await run()).toBe("moved");
    expect(deps.move).toHaveBeenCalledOnce();
    expect(said[0].message).toBe("LocalScribe를 응용 프로그램 폴더에 설치하시겠습니까?");
  });

  it("나중에를 누르면 그 자리에서 켜고 다음에 다시 묻는다", async () => {
    const { deps, run } = setup({}, later);
    expect([await run(), await run()]).toEqual(["start", "start"]);
    expect(deps.ask).toHaveBeenCalledTimes(2);
    expect(deps.move).not.toHaveBeenCalled();
  });

  it("다시 묻지 않기를 고르면 다음부터 묻지 않는다. 설치된 앱이 생기면 다시 묻는다", async () => {
    const first = setup({}, { response: 1, checkboxChecked: true });
    expect([await first.run(), await first.run()]).toEqual(["start", "start"]);
    expect(first.deps.ask).toHaveBeenCalledOnce();
    expect(fs.existsSync(path.join(dir, "data", DECLINED_FILE))).toBe(true);

    const update = setup({ installed: () => ({ version: "0.1.0" }) });
    expect(await update.run()).toBe("moved");
    expect(update.said).toHaveLength(1);
  });

  it("암호 창을 닫으면 그 자리에서 켠다", async () => {
    const { said, run } = setup({ move: () => "canceled" });
    expect(await run()).toBe("start");
    expect(said).toHaveLength(1);
  });

  it("옮기지 못하면 직접 설치하는 방법을 알리고 그 자리에서 켠다", async () => {
    const { deps, said, run } = setup({
      move: () => {
        throw new Error("Failed to copy");
      },
    });
    expect(await run()).toBe("start");
    expect(said[1].message).toBe("응용 프로그램 폴더에 설치하지 못했습니다");
    expect(said[1].detail).toContain("끌어다 놓으면");
    expect(said[1].detail).toContain("이 위치에서 실행합니다");
    expect(deps.log).toHaveBeenCalledWith(expect.stringContaining("Failed to copy"));
  });
});

describe("이미 있는 앱 바꾸기", () => {
  it.each([
    ["0.1.0", "LocalScribe를 0.2.0 버전으로 업데이트하시겠습니까?", "0.1.0 버전을 0.2.0 버전으로 바꾼 뒤", "업데이트"],
    ["0.2.0", "LocalScribe를 다시 설치하시겠습니까?", "같은 0.2.0 버전이 이미 있습니다. 이 앱으로 바꾼 뒤", "다시 설치"],
    ["0.10.0", "더 새로운 LocalScribe가 이미 있습니다", "0.10.0 버전을 0.2.0 버전으로 바꾼 뒤", "이전 버전으로 바꾸기"],
    [null, "LocalScribe를 0.2.0 버전으로 업데이트하시겠습니까?", "설치된 앱을 0.2.0 버전으로 바꾼 뒤", "업데이트"],
  ])("설치된 버전이 %s이면 그에 맞게 묻고 바꾼다", async (version, message, detail, button) => {
    const { deps, said, run } = setup({ installed: () => ({ version }) });
    expect(await run()).toBe("moved");
    expect(said[0].message).toBe(message);
    expect(said[0].detail).toContain(detail);
    expect(said[0].buttons).toEqual([button, "취소"]);
    expect(deps.requestQuit).not.toHaveBeenCalled();
  });

  it("더 새로운 버전이 있으면 취소가 기본이다", async () => {
    const { said, run } = setup({ installed: () => ({ version: "0.3.0" }) });
    await run();
    expect(said[0].defaultId).toBe(1);
  });

  it("취소하면 옮기지도 켜지도 않는다", async () => {
    const { deps, run } = setup({ installed: () => ({ version: "0.1.0" }) }, later);
    expect(await run()).toBe("quit");
    expect(deps.move).not.toHaveBeenCalled();
  });

  it("옮기지 못하면 알리고 끝낸다", async () => {
    const { said, run } = setup({
      installed: () => ({ version: "0.1.0" }),
      move: () => {
        throw new Error("Failed to delete existing application");
      },
    });
    expect(await run()).toBe("quit");
    expect(said[1].detail).not.toContain("이 위치에서 실행합니다");
  });
});

describe("켜져 있는 앱 바꾸기", () => {
  const copy = { pid: 4242, version: "0.1.0" };
  const busy = { alone: false, running: () => copy };

  it("종료를 부탁하고, 끝난 뒤에 잠금을 이어받아 바꾼다", async () => {
    const order: string[] = [];
    let polls = 0;
    const { said, run } = setup({
      ...busy,
      requestQuit: (c) => void order.push(`quit ${c.pid}`),
      alive: () => ++polls < 4,
      claim: () => order.push("claim") > 0,
      move: () => (order.push("move"), "moved"),
    });
    expect(await run()).toBe("moved");
    expect(order).toEqual(["quit 4242", "claim", "move"]);
    expect(said).toHaveLength(1);
    expect(said[0].detail).toMatch(/^실행 중인 LocalScribe를 종료하고 0\.1\.0 버전을 0\.2\.0 버전으로 바꾼 뒤 다시 켭니다\./);
  });

  it("취소하면 켜져 있는 앱을 그대로 둔다", async () => {
    const { deps, run } = setup(busy, later);
    expect(await run()).toBe("quit");
    expect(deps.requestQuit).not.toHaveBeenCalled();
  });

  it("오래 걸리면 다시 묻고, 종료 부탁은 한 번만 한다", async () => {
    let left = Infinity;
    const { deps, said, slept, run } = setup({ ...busy, alive: () => left-- > 0 }, { response: 0 }, { response: 0 }, { response: 1 });
    expect(await run()).toBe("quit");
    expect(said.map((s) => s.message).slice(1)).toEqual(Array(2).fill("실행 중인 LocalScribe가 아직 종료되지 않았습니다"));
    expect(slept()).toBe(2 * ASK_AGAIN_MS);
    expect(deps.requestQuit).toHaveBeenCalledOnce();
    expect(deps.move).not.toHaveBeenCalled();
  });

  it("그사이 끝나서 종료를 부탁하지 못해도 바꾼다", async () => {
    const { run } = setup({
      ...busy,
      requestQuit: () => {
        throw new Error("kill ESRCH");
      },
    });
    expect(await run()).toBe("moved");
  });

  it("실행 중 목록에서 늦게 빠져도 기다렸다가 바꾼다", async () => {
    let tries = 0;
    const { said, run } = setup({ ...busy, move: () => (++tries < 3 ? "busy" : "moved") });
    expect(await run()).toBe("moved");
    expect(said).toHaveLength(1);

    const stuck = setup({ ...busy, move: () => "busy" });
    expect(await stuck.run()).toBe("quit");
    expect(stuck.said[1].detail).toContain("실행 중입니다");
  });

  it("LocalScribe.app이 아닌 것이 데이터를 쓰고 있으면 묻지 않고 물러난다", async () => {
    const { deps, run } = setup({ alone: false });
    expect(await run()).toBe("quit");
    expect(deps.ask).not.toHaveBeenCalled();
  });
});

describe("다른 자리의 LocalScribe 알아보기", () => {
  function bundle(name: string, info?: string): string {
    const app = path.join(dir, name);
    fs.mkdirSync(path.join(app, "Contents", "Resources"), { recursive: true });
    if (info !== undefined) fs.writeFileSync(path.join(app, "Contents", "Resources", "build-info.json"), info);
    return app;
  }

  it("응용 프로그램 폴더의 버전을 읽는다", () => {
    expect(installedCopy(dir)).toBeNull();
    bundle("LocalScribe.app");
    expect(installedCopy(dir)).toEqual({ version: null });
    bundle("LocalScribe.app", '{"version":"0.1.0","commit":"610d20d51618"}');
    expect(installedCopy(dir)).toEqual({ version: "0.1.0" });
  });

  it("잠금을 쥔 앱의 pid와 버전을 읽는다", () => {
    expect(runningCopy(dir, () => "")).toBeNull();
    fs.symlinkSync("my-Mac-2.local-4242", path.join(dir, "SingletonLock"));
    const app = bundle("LocalScribe 2.app", '{"version":"0.1.0"}');
    const executable = vi.fn(() => `${app}/Contents/MacOS/LocalScribe`);
    expect(runningCopy(dir, executable)).toEqual({ pid: 4242, version: "0.1.0" });
    expect(executable).toHaveBeenCalledWith(4242);
    expect(runningCopy(dir, () => "/x/Electron.app/Contents/MacOS/Electron")).toBeNull();
  });

  it("종료 부탁을 알아듣는 버전에는 부탁을, 그 전 버전에는 SIGTERM을 보낸다", () => {
    const how = (version: string | null) => {
      const claim = vi.fn();
      const kill = vi.fn();
      askToQuit({ pid: 7, version }, claim, kill);
      if (claim.mock.calls.length > 0) expect(isQuitRequest(claim.mock.calls[0][0])).toBe(true);
      return [claim.mock.calls.length, kill.mock.calls];
    };
    expect(how("0.1.0")).toEqual([0, [[7]]]);
    expect(how(null)).toEqual([0, [[7]]]);
    expect(how("1.0.0")).toEqual([1, []]);
    expect(how("1.0.0")).toEqual([1, []]);
    expect([undefined, null, {}, "quitForInstall", QUIT_REQUEST].map(isQuitRequest)).toEqual([false, false, false, false, true]);
  });

  it("켜져 있는 옛 앱을 앞으로 보내는 Electron의 기본 동작을 쓰지 않는다", () => {
    const app = (conflict: "exists" | "existsAndRunning" | null, result = true) => ({
      moveToApplicationsFolder: (o?: { conflictHandler?: (t: "exists" | "existsAndRunning") => boolean }) =>
        conflict === null ? result : o?.conflictHandler?.(conflict) === true && result,
    });
    expect(moveToApplications(app(null))).toBe("moved");
    expect(moveToApplications(app("exists"))).toBe("moved");
    expect(moveToApplications(app("existsAndRunning"))).toBe("busy");
    expect(moveToApplications(app(null, false))).toBe("canceled");
  });
});
