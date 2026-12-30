// desktop/scripts/make-signing-key.mjs
// LocalScribe를 서명할 열쇠를 만든다: .tools/signing/localscribe.pem과 signing.json의 지문. 왜 필요한지는 lib/signing.mjs에 있다.
//
// 한 번만 돌린다. 열쇠가 바뀌면 이미 쓰고 있는 사람은 다음 업데이트 뒤에 마이크·시스템 오디오 권한을 다시 허용해야 한다.
// 다른 Mac에서 빌드하려면 이 파일을 그 Mac의 같은 자리로 복사한다.
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { X509Certificate } from "node:crypto";
import { KEY_FILE } from "./lib/signing.mjs";

const desktop = path.resolve(import.meta.dirname, "..");
const repo = process.argv[2] ?? path.resolve(desktop, "..");
const key = path.join(repo, KEY_FILE);
if (fs.existsSync(key)) {
  console.error(`이미 있습니다: ${key}`);
  process.exit(1);
}
fs.mkdirSync(path.dirname(key), { recursive: true, mode: 0o700 });
const usage = ["basicConstraints=critical,CA:false", "keyUsage=critical,digitalSignature", "extendedKeyUsage=critical,codeSigning"];
execFileSync(
  "/usr/bin/openssl",
  ["req", "-x509", "-newkey", "rsa:2048", "-sha256", "-nodes", "-days", "7300", "-subj", "/CN=LocalScribe", "-keyout", `${key}.new`, "-out", `${key}.crt`,
    ...usage.flatMap((u) => ["-addext", u])],
  { stdio: ["ignore", "ignore", "pipe"] },
);
const certificate = fs.readFileSync(`${key}.crt`, "utf8");
fs.writeFileSync(key, fs.readFileSync(`${key}.new`, "utf8") + certificate, { mode: 0o600 });
fs.rmSync(`${key}.new`);
fs.rmSync(`${key}.crt`);

const identity = new X509Certificate(certificate).fingerprint.replaceAll(":", "");
const file = path.join(repo, "desktop", "scripts", "signing.json");
fs.writeFileSync(file, `${JSON.stringify({ identity, selfSigned: true, teamId: "not set", notaryProfile: "none" }, null, 2)}\n`);
console.log(`서명 열쇠: ${key}\n지문: ${identity} → desktop/scripts/signing.json`);
