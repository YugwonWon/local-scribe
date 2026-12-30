import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { APPLE_KEY_FILE, codesign, KEY_FILE, loadSigning, openKeychain, useIdentity, withoutTeam } from "../../scripts/lib/signing.mjs";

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
    expect(() => openKeychain(repo, { identity: "A".repeat(40), teamId: "not set", selfSigned: true })).toThrow(/make-signing-key/);
  });

  it("다른 버전을 서명해도 앱의 신원이 같고, 사용자의 키체인 목록은 그대로다", () => {
    const before = userKeychains();
    makeKey(repo);
    expect(fs.statSync(path.join(repo, KEY_FILE)).mode & 0o777).toBe(0o600);
    const signing = loadSigning(path.join(repo, "desktop"));
    expect(withoutTeam(signing)).toBe(true);
    expect(() => openKeychain(repo, { identity: "A".repeat(40), teamId: "not set", selfSigned: true })).toThrow(/지문/);
    expect(opened()).toEqual([]);

    const close = openKeychain(repo, signing);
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

  it("Apple 인증서는 열쇠 파일이 없으면 로그인 키체인에서 찾는다", () => {
    expect(() => useIdentity(repo, { identity: "A".repeat(40), teamId: "ABCDE12345", notaryProfile: "localscribe" })).toThrow(/키체인에 서명 신원/);
    expect(opened()).toEqual([]);
  });

  it("우리 팀의 Apple 서명을 만들지 못하는 인증서로는 시작하지 않는다", () => {
    fs.copyFileSync(path.join(repo, KEY_FILE), path.join(repo, APPLE_KEY_FILE));
    const { identity } = loadSigning(path.join(repo, "desktop"));
    expect(() => useIdentity(repo, { identity, teamId: "ABCDE12345", notaryProfile: "localscribe" })).toThrow(/Apple 팀 ABCDE12345의 서명/);
    expect(opened()).toEqual([]);
  });

  it("이미 있는 열쇠를 덮어쓰지 않는다", () => {
    const key = fs.readFileSync(path.join(repo, KEY_FILE), "utf8");
    expect(() => makeKey(repo)).toThrow();
    expect(fs.readFileSync(path.join(repo, KEY_FILE), "utf8")).toBe(key);
  });
});
