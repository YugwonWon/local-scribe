import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { codesign, KEY_FILE, loadSigning, openKeychain, withoutTeam } from "../../scripts/lib/signing.mjs";

// 진짜 openssl·security·codesign을 돌린다. 만든 열쇠와 키체인은 모두 임시 폴더에 있다.
const mac = process.platform === "darwin";
const makeKey = (repo: string) => execFileSync(process.execPath, [path.resolve(__dirname, "../../scripts/make-signing-key.mjs"), repo], { encoding: "utf8", stdio: "pipe" });
const identityOf = (file: string) => /designated => (.+)$/m.exec(execFileSync("codesign", ["-d", "-r-", file], { encoding: "utf8", stdio: "pipe" }))?.[1];

describe.skipIf(!mac)("직접 만든 서명 열쇠", () => {
  let repo: string;
  const userKeychains = () => execFileSync("security", ["list-keychains", "-d", "user"], { encoding: "utf8" });
  beforeAll(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "signing-key-"));
    fs.mkdirSync(path.join(repo, "desktop", "scripts"), { recursive: true });
    vi.stubEnv("TMPDIR", repo); // 임시 키체인이 생기는 자리
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    fs.rmSync(repo, { recursive: true, force: true });
  });
  const opened = () => fs.readdirSync(repo).filter((name) => name.startsWith("localscribe-signing-"));

  it("열쇠가 없으면 만드는 방법을 알리고 멈춘다", () => {
    expect(() => openKeychain(repo, "A".repeat(40))).toThrow(/make-signing-key/);
  });

  it("다른 버전을 서명해도 앱의 신원이 같고, 사용자의 키체인 목록은 그대로다", () => {
    const before = userKeychains();
    makeKey(repo);
    expect(fs.statSync(path.join(repo, KEY_FILE)).mode & 0o777).toBe(0o600);
    const signing = loadSigning(path.join(repo, "desktop"));
    expect(withoutTeam(signing)).toBe(true);
    expect(() => openKeychain(repo, "A".repeat(40))).toThrow(/지문/);
    expect(opened()).toEqual([]);

    const close = openKeychain(repo, signing.identity);
    expect(opened()).toHaveLength(1);
    const apps = ["/usr/bin/true", "/usr/bin/false"].map((source, i) => {
      const file = path.join(repo, `v${i}`);
      fs.copyFileSync(source, file);
      codesign(signing.identity, null, [file], { extra: ["--identifier", "io.github.yugwonwon.localscribe"] });
      execFileSync("codesign", ["--verify", "--strict", file]);
      return file;
    });
    expect(identityOf(apps[0])).toBe(`identifier "io.github.yugwonwon.localscribe" and certificate leaf = H"${signing.identity.toLowerCase()}"`);
    expect(identityOf(apps[1])).toBe(identityOf(apps[0]));
    expect(userKeychains()).toBe(before);
    close();
    expect(opened()).toEqual([]);
  });

  it("이미 있는 열쇠를 덮어쓰지 않는다", () => {
    const key = fs.readFileSync(path.join(repo, KEY_FILE), "utf8");
    expect(() => makeKey(repo)).toThrow();
    expect(fs.readFileSync(path.join(repo, KEY_FILE), "utf8")).toBe(key);
  });
});
