// desktop/scripts/lib/signing.mjs
// 앱을 서명할 신원(scripts/signing.json)을 읽고 codesign을 부른다.
//
// signing.json에는 비밀이 없다. 지문은 서명한 앱에서 누구나 읽을 수 있다. 개인 키는 .tools/signing에만 있고
// git에 올리지 않는다. 이름 대신 지문을 쓰는 이유는, 키체인에 이름이 같은 인증서가 둘이면 codesign이
// `ambiguous`로 멈추기 때문이다.
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const FINGERPRINT = /^[0-9A-F]{40}$/;
/** 인증서 없는 서명(ad-hoc). 앱의 신원이 빌드마다 바뀐다. */
export const AD_HOC = "-";

/**
 * 직접 만든 서명 열쇠(scripts/make-signing-key.mjs).
 *
 * macOS는 마이크·시스템 오디오 권한을 앱의 신원에 묶어 기억한다. ad-hoc이면 신원이 빌드마다 바뀌어서, 업데이트한 뒤
 * 권한이 켜져 보이는데도 소리가 들어오지 않을 수 있다. 같은 열쇠로 서명하면 버전이 바뀌어도 신원이 같다.
 *
 * Apple 인증서가 없을 때 쓴다. 받은 사람은 버전마다 한 번 "그래도 열기"를 눌러야 한다.
 */
export const KEY_FILE = path.join(".tools", "signing", "localscribe.pem");
/** Apple의 Developer ID 인증서. 개인 키와 인증서를 이어 붙인 파일이다. 만드는 방법은 docs/DEVELOPMENT.md에 있다. */
export const APPLE_KEY_FILE = path.join(".tools", "signing", "developer-id.pem");
/** openKeychain이 연 키체인: `{ home, selfSigned }`. codesign은 HOME 아래의 설정에서 키체인을 찾는다. */
let opened = null;

/** scripts/signing.json을 읽고 모양을 확인한다. 없거나 어긋나면 던진다. ad-hoc으로 조용히 넘어가지 않는다. */
export function loadSigning(desktopDir) {
  const file = path.join(desktopDir, "scripts", "signing.json");
  if (!fs.existsSync(file)) {
    throw new Error(`scripts/signing.json이 없다 — 서명 없이 패키징하지 않는다: ${file}`);
  }
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const key of ["identity", "teamId", "notaryProfile"]) {
    if (typeof raw[key] !== "string" || raw[key] === "") throw new Error(`signing.json에 ${key}가 없다`);
  }
  if (raw.identity !== AD_HOC && !FINGERPRINT.test(raw.identity)) {
    throw new Error(`signing.json의 identity는 sha1 지문 40자여야 한다 (이름은 중복될 수 있다): ${raw.identity}`);
  }
  const signing = { identity: raw.identity, teamId: raw.teamId, notaryProfile: raw.notaryProfile };
  return raw.selfSigned === true ? { ...signing, selfSigned: true } : signing;
}

/** Apple 팀 ID·hardened runtime·공증이 없는 서명인가 */
export const withoutTeam = (signing) => signing.identity === AD_HOC || signing.selfSigned === true;

/** 서명할 준비를 한다. 열쇠 파일이 있으면 그것을, 없으면 로그인 키체인에 있는 Apple 인증서를 쓴다. */
export function useIdentity(repo, signing) {
  if (signing.identity === AD_HOC) return;
  if (signing.selfSigned || fs.existsSync(path.join(repo, APPLE_KEY_FILE))) openKeychain(repo, signing);
  else assertIdentityInKeychain(signing.identity);
}

/**
 * 서명 열쇠를 이번 빌드에만 쓸 키체인에 넣는다. 돌려주는 함수를 부르거나 프로그램이 끝나면 지운다.
 * 사용자의 키체인과 검색 목록은 건드리지 않는다 — `security`와 codesign을 임시 HOME으로 돌린다.
 */
export function openKeychain(repo, { identity, teamId, selfSigned = false }) {
  const key = path.join(repo, selfSigned ? KEY_FILE : APPLE_KEY_FILE);
  if (!fs.existsSync(key)) {
    const create = selfSigned ? "새로 만들려면 node desktop/scripts/make-signing-key.mjs" : "만드는 방법은 docs/DEVELOPMENT.md에 있다.";
    throw new Error(`서명 열쇠가 없다: ${key}\n다른 Mac에 있으면 복사해 온다. ${create}`);
  }
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "localscribe-signing-"));
  const close = () => {
    fs.rmSync(home, { recursive: true, force: true });
    if (opened?.home === home) opened = null;
  };
  process.on("exit", close);
  try {
    fs.mkdirSync(path.join(home, "Library", "Preferences"), { recursive: true });
    const p12 = path.join(home, "key.p12");
    const keychain = path.join(home, "signing.keychain-db");
    const password = randomBytes(16).toString("hex");
    const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, HOME: home } });
    // `security import`는 새 OpenSSL의 기본 암호(AES)로 묶은 p12를 읽지 못한다.
    const pbe = ["-keypbe", "PBE-SHA1-3DES", "-certpbe", "PBE-SHA1-3DES", "-macalg", "sha1"];
    run("/usr/bin/openssl", "pkcs12", "-export", "-in", key, "-out", p12, "-passout", `pass:${password}`, ...pbe);
    run("security", "create-keychain", "-p", password, keychain);
    run("security", "set-keychain-settings", keychain); // 저절로 잠기지 않게 한다
    run("security", "import", p12, "-k", keychain, "-P", password, "-T", "/usr/bin/codesign");
    fs.rmSync(p12);
    run("security", "set-key-partition-list", "-S", "apple-tool:,apple:", "-s", "-k", password, keychain);
    run("security", "list-keychains", "-d", "user", "-s", keychain);
    if (!run("security", "find-identity", "-p", "codesigning", keychain).includes(identity)) {
      throw new Error(`서명 열쇠가 signing.json의 지문(${identity})과 다르다: ${key}`);
    }
    if (!selfSigned) assertAppleTeam(identity, teamId, home);
  } catch (e) {
    close();
    throw e;
  }
  opened = { home, selfSigned };
  return close;
}

/**
 * 파일 하나를 서명해 보고 우리 팀의 Apple 서명인지 본다. 아니면 몇 분 뒤 공증에서야 거절된다.
 * 중간 인증서를 찾는 것은 trustd이고, trustd는 임시 키체인이 아니라 로그인 키체인을 본다.
 */
function assertAppleTeam(identity, teamId, home) {
  const sample = path.join(home, "sample");
  fs.writeFileSync(sample, "LocalScribe");
  const env = { ...process.env, HOME: home };
  const signed = spawnSync("codesign", ["--sign", identity, "--timestamp=none", sample], { encoding: "utf8", env });
  const shown = spawnSync("codesign", ["--display", "--verbose=2", sample], { encoding: "utf8", env });
  if (signed.status === 0 && shown.stderr.includes(`TeamIdentifier=${teamId}\n`)) return;
  throw new Error(
    `Apple 팀 ${teamId}의 서명을 만들지 못한다. 인증서의 기한과 로그인 키체인의 중간 인증서(DeveloperIDG2CA.cer)를 확인한다.\n${signed.stderr.trim()}`,
  );
}

/** 그 지문이 이 키체인에 있는지. 없으면 빌드를 시작하기 전에 멈춘다. */
export function assertIdentityInKeychain(identity) {
  if (identity === AD_HOC) return;
  const r = spawnSync("security", ["find-identity", "-v", "-p", "codesigning"], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("security find-identity 실패");
  if (!(r.stdout ?? "").includes(identity)) throw new Error(`키체인에 서명 신원 ${identity}가 없다`);
}

/**
 * codesign 한 번.
 *
 * Apple 인증서로 서명할 때는 hardened runtime을 기본으로 켠다. 공증이 번들 안의 **모든** 실행 파일에 요구하므로,
 * entitlements가 없다고 해서 끄면 안 된다. dylib에는 붙어도 무해하다. `--timestamp`도 공증의 조건이다.
 *
 * @param {string} identity
 * @param {string | null} entitlements
 * @param {string[]} targets
 * @param {{ runtime?: boolean, extra?: string[] }} [opts]
 */
export function codesign(identity, entitlements, targets, { runtime = true, extra = [] } = {}) {
  const args = ["--force", "--sign", identity];
  // ad-hoc과 직접 만든 열쇠에는 팀이 없다. hardened runtime을 켜면 library validation이 같은 팀의 라이브러리를 찾다가
  // postgres의 확장(pgvector·pg_bigm)을 거부한다. 시각 도장도 Apple 인증서가 있어야 찍힌다.
  if (opened?.selfSigned) args.push("--timestamp=none");
  else if (identity !== AD_HOC) {
    if (runtime) args.push("--options", "runtime");
    args.push("--timestamp");
  }
  if (entitlements !== null) args.push("--entitlements", entitlements);
  args.push(...extra, ...targets);
  execFileSync("codesign", args, opened === null ? { stdio: "inherit" } : { stdio: "inherit", env: { ...process.env, HOME: opened.home } });
}
