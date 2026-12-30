// release.mjs를 임시 저장소에서 끝까지 돌린다. gh는 인자만 적는 가짜라 실제로 올라가는 것은 없다.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve(__dirname, "../../scripts/release.mjs");
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function setup({ onGitHub = true, released = false } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "release-")));
  dirs.push(root);
  const repo = path.join(root, "repo");
  const out = path.join(repo, "desktop", "out", "release");
  const write = (file: string, body: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), body);
  };
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: repo, encoding: "utf8" }).trim();
  const commit = () => {
    git("add", "-A");
    git("commit", "-q", "-m", "x");
    return git("rev-parse", "HEAD");
  };

  write("package.json", JSON.stringify({ repository: { url: "git+https://github.com/me/app.git" } }));
  write("desktop/package.json", JSON.stringify({ version: "1.2.0" }));
  write("CHANGELOG.md", "# 바뀐 점\n\n## 1.2.0 (2027-01-02)\n\n- 새 기능\n\n## 1.1.0\n\n- 옛 기능\n");
  write("app.ts", "1");
  write(".gitignore", "out/\n");
  execFileSync("git", ["init", "-q", repo]);
  const built = commit();
  const dmg = (over: Record<string, string> = {}) => {
    write("desktop/out/release/LocalScribe.dmg", "dmg");
    const sha256 = createHash("sha256").update("dmg").digest("hex");
    write("desktop/out/release/LocalScribe.dmg.sha256", `${sha256}  LocalScribe.dmg\n`);
    write("desktop/out/release/build.json", JSON.stringify({ version: "1.2.0", commit: git("rev-parse", "--short=12", "HEAD"), sha256, ...over }));
  };
  dmg();

  const log = path.join(root, "gh.log");
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  const answers = `case "$1 $2" in "api "*) exit ${onGitHub ? 0 : 1};; "release view") exit ${released ? 0 : 1};; esac`;
  fs.writeFileSync(path.join(bin, "gh"), `#!/bin/bash\necho "$*" >> "${log}"\n${answers}\n`, { mode: 0o755 });

  const run = (...args: string[]) => {
    const env = { ...process.env, LOCALSCRIBE_REPO: repo, PATH: `${bin}:${process.env.PATH}`, GH_TOKEN: "x" };
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { env, encoding: "utf8" });
    const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
    return { status: r.status, out: r.stdout + r.stderr, created: calls.split("\n").find((l) => l.startsWith("release create")) };
  };
  return { run, write, commit, dmg, out, built };
}

describe("release.mjs", () => {
  it("그냥 부르면 무엇을 올릴지 보여 주기만 한다", () => {
    const { run } = setup();
    const r = run();
    expect(r.status).toBe(0);
    expect(r.out).toContain("v1.2.0");
    expect(r.out).toContain("- 새 기능");
    expect(r.out).not.toContain("옛 기능");
    expect(r.created).toBeUndefined();
  });

  it("--publish를 붙이면 dmg와 sha256을 지금 커밋의 릴리스로 올린다", () => {
    const { run, out, built } = setup();
    const r = run("--publish");
    expect(r.status).toBe(0);
    expect(r.created).toContain(`release create v1.2.0 ${out}/LocalScribe.dmg ${out}/LocalScribe.dmg.sha256 --repo me/app --target ${built}`);
    expect(r.created).toContain("--latest");
    expect(fs.readFileSync(path.join(out, "notes.md"), "utf8")).toBe("- 새 기능\n");
    expect(r.out).toContain("https://github.com/me/app/releases/latest/download/LocalScribe.dmg");
  });

  it("앱을 만든 뒤 문서만 고쳤으면 그 dmg를 올릴 수 있다", () => {
    const { run, write, commit } = setup();
    write("README.md", "고침");
    commit();
    expect(run().status).toBe(0);
  });

  it.each([
    ["커밋하지 않은 변경", (s: ReturnType<typeof setup>) => s.write("app.ts", "2"), /커밋하지 않은 변경/],
    ["앱을 만든 뒤 바뀐 코드", (s: ReturnType<typeof setup>) => (s.write("app.ts", "2"), s.commit()), /코드가 바뀌었습니다/],
    ["커밋하지 않은 코드로 만든 dmg", (s: ReturnType<typeof setup>) => s.dmg({ commit: "0123456789ab-dirty" }), /커밋하지 않은 코드/],
    ["다른 버전의 dmg", (s: ReturnType<typeof setup>) => s.dmg({ version: "1.1.0" }), /1\.1\.0 버전/],
    ["만든 뒤 바뀐 dmg", (s: ReturnType<typeof setup>) => s.write("desktop/out/release/LocalScribe.dmg", "x"), /sha256과 맞지 않습니다/],
    ["없는 dmg", (s: ReturnType<typeof setup>) => fs.rmSync(path.join(s.out, "LocalScribe.dmg")), /파일이 없습니다/],
  ])("%s이면 멈춘다", (_, change, message) => {
    const s = setup();
    change(s);
    const r = s.run("--publish");
    expect(r.status).toBe(1);
    expect(r.out).toMatch(message);
    expect(r.created).toBeUndefined();
  });

  it.each([
    ["GitHub에 없는 커밋", { onGitHub: false }, /git push/],
    ["이미 있는 버전", { released: true }, /이미 있습니다/],
  ])("%s이면 멈춘다", (_, state, message) => {
    const r = setup(state).run("--publish");
    expect(r.status).toBe(1);
    expect(r.out).toMatch(message);
    expect(r.created).toBeUndefined();
  });

  it("CHANGELOG에 그 버전의 절이 없으면 멈춘다", () => {
    const { run, write, commit } = setup();
    write("CHANGELOG.md", "## 1.1.0\n\n- 옛 기능\n");
    commit();
    expect(run("--publish").out).toMatch(/"## 1\.2\.0" 절이 없습니다/);
  });
});
