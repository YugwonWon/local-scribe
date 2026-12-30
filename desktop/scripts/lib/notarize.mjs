// desktop/scripts/lib/notarize.mjs
// Apple 공증. signing.json에 Apple 인증서를 적었을 때만 쓴다.
import { execFileSync, spawnSync } from "node:child_process";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

/** `upload`(zip이나 dmg)를 제출하고, 통과하면 `target`에 결과를 붙인다. 거절되면 이유를 찍고 던진다. */
export function notarize(upload, target, profile) {
  console.log(`$ notarytool submit ${upload}`);
  const r = spawnSync(
    "xcrun",
    ["notarytool", "submit", upload, "--keychain-profile", profile, "--wait", "--timeout", "30m", "--output-format", "json"],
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
    if (id !== undefined) spawnSync("xcrun", ["notarytool", "log", id, "--keychain-profile", profile], { stdio: "inherit" });
    const cause = r.error !== undefined ? r.error.message : `exit ${r.status}`;
    throw new Error(`공증 실패: status=${answer.status ?? "unknown"}, 제출 번호 ${id ?? "없음"} (${cause})`);
  }
  execFileSync("xcrun", ["stapler", "staple", target], { stdio: "inherit" });
}
