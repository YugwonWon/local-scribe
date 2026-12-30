// desktop/scripts/lib/notarize.mjs
// Apple 공증. signing.json에 Apple 인증서를 적었을 때만 쓴다.
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

/**
 * notarytool에 넘길 로그인. `.tools/signing/notary.json`이 있으면 거기 적힌 App Store Connect API 키 파일을 쓰고, 없으면
 * 키체인에 저장한 프로필을 쓴다. 키체인의 프로필은 화면이 잠기면 읽을 수 없어, 자리를 비운 사이의 빌드가 끝에서 실패한다.
 */
export function notaryLogin(repo, profile) {
  const file = path.join(repo, ".tools", "signing", "notary.json");
  if (!fs.existsSync(file)) return ["--keychain-profile", profile];
  const { key, keyId, issuer } = JSON.parse(fs.readFileSync(file, "utf8"));
  if (![key, keyId, issuer].every((v) => typeof v === "string" && v !== "")) throw new Error(`key, keyId, issuer가 모두 있어야 한다: ${file}`);
  return ["--key", path.join(path.dirname(file), key), "--key-id", keyId, "--issuer", issuer];
}

/** Apple이 이 로그인을 받아 주는지. 아니면 빌드를 시작하기 전에 멈춘다. */
export function assertNotaryLogin(login) {
  const r = spawnSync("xcrun", ["notarytool", "history", ...login], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`Apple 공증에 로그인하지 못했다. docs/DEVELOPMENT.md의 Signing을 본다.\n${(r.stderr || r.stdout || "").trim()}`);
}

/** `upload`(zip이나 dmg)를 제출하고, 통과하면 `target`에 결과를 붙인다. 거절되면 이유를 찍고 던진다. */
export function notarize(upload, target, login) {
  console.log(`$ notarytool submit ${upload}`);
  const r = spawnSync(
    "xcrun",
    ["notarytool", "submit", upload, ...login, "--wait", "--timeout", "30m", "--output-format", "json"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  const out = r.stdout ?? "";
  console.log(out);
  let answer = {};
  try {
    answer = JSON.parse(out);
  } catch {
    // 도중에 끊기면 JSON이 아니다. 제출 번호는 아래에서 글자로 찾는다.
  }
  if (answer.status !== "Accepted") {
    const id = answer.id ?? UUID.exec(out)?.[0];
    if (id !== undefined) spawnSync("xcrun", ["notarytool", "log", id, ...login], { stdio: "inherit" });
    const cause = r.error !== undefined ? r.error.message : `exit ${r.status}`;
    throw new Error(`공증 실패: status=${answer.status ?? "unknown"}, 제출 번호 ${id ?? "없음"} (${cause})`);
  }
  execFileSync("xcrun", ["stapler", "staple", target], { stdio: "inherit" });
}
