import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = path.join(__dirname, "../../../uninstall.sh");
const ID = "io.github.yugwonwon.localscribe";

let home: string;
let app: string;
let data: string;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "localscribe-uninstall-"));
  app = path.join(home, "Applications", "LocalScribe.app");
  data = path.join(home, "Library", "Application Support", "LocalScribe");
  fs.mkdirSync(path.join(app, "Contents", "MacOS"), { recursive: true });
  fs.mkdirSync(path.join(data, "data", "storage"), { recursive: true });
  fs.writeFileSync(path.join(data, "config.json"), "{}");
  fs.mkdirSync(path.join(home, "Library", "Preferences"), { recursive: true });
  fs.writeFileSync(path.join(home, "Library", "Preferences", `${ID}.plist`), "");
  // 옆 앱의 자료. 어떤 경우에도 남아야 한다.
  fs.mkdirSync(path.join(home, "Library", "Application Support", "LocalScribeOther"));
  // 이 Mac의 권한과 환경설정은 건드리지 않는다. 불린 것만 적는다.
  const bin = path.join(home, "bin");
  fs.mkdirSync(bin);
  for (const name of ["tccutil", "defaults"]) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/bash\necho "${name} $*" >> "${home}/calls"\n`, { mode: 0o755 });
  }
});

afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function uninstall(args: string[], input = "", env: Record<string, string> = {}) {
  const r = spawnSync("/bin/bash", [SCRIPT, ...args], {
    input,
    encoding: "utf8",
    env: { HOME: home, PATH: `${home}/bin:/usr/bin:/bin`, LOCALSCRIBE_APP: app, LOCALSCRIBE_LANG: "en", ...env },
  });
  return { status: r.status, out: r.stdout + r.stderr };
}
const left = () => ({ app: fs.existsSync(app), data: fs.existsSync(data) });
const calls = () => (fs.existsSync(`${home}/calls`) ? fs.readFileSync(`${home}/calls`, "utf8") : "");

describe("uninstall.sh", () => {
  it("--app은 앱만 지우고 회의록이 남았다고 알린다", () => {
    const r = uninstall(["--app", "--yes"]);
    expect(r).toMatchObject({ status: 0, out: expect.stringContaining("Your meetings are still on this Mac") });
    expect(left()).toEqual({ app: false, data: true });
    expect(calls()).toContain(`tccutil reset All ${ID}`);
    expect(calls()).not.toContain("defaults delete");
  });

  it("--all은 앱과 앱이 남긴 것을 모두 지우고 다른 앱의 폴더는 두지 않고 지나친다", () => {
    expect(uninstall(["--all", "--yes"]).status).toBe(0);
    expect(left()).toEqual({ app: false, data: false });
    expect(fs.readdirSync(path.join(home, "Library", "Preferences"))).toEqual([]);
    expect(fs.readdirSync(path.join(home, "Library", "Application Support"))).toEqual(["LocalScribeOther"]);
  });

  it("고르는 자리에서 그만두면 아무것도 지우지 않는다", () => {
    for (const input of ["", "3\n", "x\n", "2\nyes\n", "2\n\n"]) {
      expect(uninstall([], input)).toMatchObject({ status: 0, out: expect.stringContaining("Nothing was removed") });
      expect(left()).toEqual({ app: true, data: true });
    }
    expect(uninstall(["--all"], "").out).toContain("Nothing was removed");
    expect(left()).toEqual({ app: true, data: true });
    expect(calls()).toBe("");
  });

  it("골라서 확인하면 지운다", () => {
    expect(uninstall([], "1\n").status).toBe(0);
    expect(left()).toEqual({ app: false, data: true });
    expect(uninstall([], "2\ndelete\n").status).toBe(0);
    expect(left()).toEqual({ app: false, data: false });
    expect(uninstall([]).out).toContain("not on this Mac");
  });

  it("한국어 Mac에서는 한국어로 묻고 '삭제'로 확인받는다", () => {
    const r = uninstall([], "2\n삭제\n", { LOCALSCRIBE_LANG: '    "ko-KR",' });
    expect(r.out).toContain("되돌릴 수 없습니다");
    expect(left()).toEqual({ app: false, data: false });
  });

  it("켜져 있으면 종료한 뒤 지우고, 종료되지 않으면 그대로 둔다", () => {
    const main = path.join(app, "Contents", "MacOS", "LocalScribe");
    const start = (body: string) => spawn("/bin/bash", ["-c", body, "x"], { stdio: "ignore" });
    const wait = (ready: () => boolean) => {
      for (let i = 0; i < 100 && !ready(); i++) spawnSync("/bin/sleep", ["0.05"]);
    };
    const alive = () => spawnSync("/usr/bin/pgrep", ["-f", `^${main}`]).status === 0;

    const stuck = start(`exec -a "${main}" /usr/bin/perl -e '$SIG{TERM} = "IGNORE"; sleep 60'`);
    wait(alive);
    const refused = uninstall(["--all", "--yes"], "", { LOCALSCRIBE_WAIT: "1" });
    expect(refused).toMatchObject({ status: 1, out: expect.stringContaining("still open") });
    expect(left()).toEqual({ app: true, data: true });
    stuck.kill("SIGKILL");
    wait(() => !alive());

    start(`exec -a "${main}" /bin/sleep 60`);
    wait(alive);
    expect(uninstall(["--app", "--yes"]).status).toBe(0);
    expect(alive()).toBe(false);
    expect(left()).toEqual({ app: false, data: true });
  });

  it("모르는 옵션이면 쓰는 법만 알려 준다", () => {
    expect(uninstall(["--al"])).toMatchObject({ status: 2, out: expect.stringContaining("usage:") });
    expect(uninstall(["--help"]).status).toBe(0);
    expect(left()).toEqual({ app: true, data: true });
  });
});
