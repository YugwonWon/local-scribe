// desktop/scripts/dmg.mjs
// 설치 파일을 만든다: 앱 만들기 → dmg → 열어서 확인 → desktop/out/release/LocalScribe.dmg
//
//   pnpm dmg                앱을 새로 만들어 담는다
//   pnpm dmg --skip-build   방금 만든 앱을 그대로 담는다
//
// 파일 이름에 버전을 넣지 않는다. README의 내려받기 링크가 언제나 최신 릴리스의 같은 이름을 가리키게 하기 위해서다.
// 창의 모양은 electron-builder.yml의 dmg에, 앱을 바로 더블클릭했을 때의 설치는 src/app/install-offer.ts에 있다.
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { notarize, notaryLogin } from "./lib/notarize.mjs";
import { codesign, loadSigning, useIdentity, withoutTeam } from "./lib/signing.mjs";
import { changedSince, git } from "./lib/source.mjs";

const desktop = path.resolve(import.meta.dirname, "..");
const repo = path.resolve(desktop, "..");
const app = path.join(desktop, "out", "mac-arm64", "LocalScribe.app");
const work = path.join(desktop, "out", "dmg");
const release = path.join(desktop, "out", "release");
const NAME = "LocalScribe.dmg";

const stop = (message) => {
  console.error(`dmg: ${message}`);
  process.exit(1);
};
const run = (cmd, args) => execFileSync(cmd, args, { cwd: desktop, stdio: "inherit" });

// 앱은 처음 켤 때 자기 빌드 표시(버전 + 커밋)를 지난번 것과 비교해, 다르면 회의록을 백업하고 나서 판올림한다.
// 커밋하지 않은 채로 두 번 만들면 표시가 같아서 그 백업을 건너뛴다.
if (git(repo, "status", "--porcelain") !== "") stop("커밋하지 않은 변경이 있습니다. 커밋한 뒤 다시 실행해 주세요.");

if (!process.argv.includes("--skip-build")) run("node", [path.join("scripts", "package.mjs")]);
if (!fs.existsSync(app)) stop(`앱이 없습니다: ${app}`);

const built = JSON.parse(fs.readFileSync(path.join(app, "Contents", "Resources", "build-info.json"), "utf8"));
const changed = changedSince(repo, built.commit);
if (changed !== "") stop(`앱을 만든 뒤(${built.commit}) 바뀐 파일이 있습니다. --skip-build 없이 실행해 주세요.\n${changed}`);

const verify = (target) => run("codesign", ["--verify", "--deep", "--strict", target]);
const identityOf = (target) => {
  const r = spawnSync("codesign", ["-d", "-r-", target], { encoding: "utf8" });
  return /designated => (.+)$/m.exec(r.stdout)?.[1];
};
verify(app);

fs.rmSync(work, { recursive: true, force: true });
const opened = path.join(work, "opened");
fs.mkdirSync(opened, { recursive: true });
const file = path.join(release, NAME);
try {
  // --prepackaged: 서명한 앱을 그대로 담는다. 없으면 electron-builder가 앱을 새로 만들어 담는다.
  run("pnpm", ["exec", "electron-builder", "--prepackaged", app, "--mac", "dmg", "-c.directories.output=out/dmg", `-c.dmg.artifactName=${NAME}`]);
  const made = path.join(work, NAME);

  const signing = loadSigning(desktop);
  if (!withoutTeam(signing)) {
    useIdentity(repo, signing);
    codesign(signing.identity, null, [made], { runtime: false });
    notarize(made, made, notaryLogin(repo, signing.notaryProfile));
  }

  // 받는 사람이 여는 것과 같은 결과인지 본다.
  run("hdiutil", ["attach", "-quiet", "-nobrowse", "-readonly", "-mountpoint", opened, made]);
  try {
    const inside = path.join(opened, "LocalScribe.app");
    verify(inside);
    if (identityOf(inside) !== identityOf(app)) throw new Error("dmg에 든 앱의 서명이 만든 앱과 다릅니다.");
    if (!withoutTeam(signing)) {
      run("xcrun", ["stapler", "validate", inside]);
      run("spctl", ["--assess", "--type", "execute", "--verbose=2", inside]); // 받은 사람의 macOS가 하는 판단
    }
    if (fs.readlinkSync(path.join(opened, "Applications")) !== "/Applications") throw new Error("응용 프로그램 폴더 바로 가기가 잘못되었습니다.");
  } finally {
    run("hdiutil", ["detach", "-quiet", opened]);
  }

  fs.rmSync(release, { recursive: true, force: true });
  fs.mkdirSync(release, { recursive: true });
  fs.renameSync(made, file);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}

const sha256 = execFileSync("shasum", ["-a", "256", NAME], { cwd: release, encoding: "utf8" });
fs.writeFileSync(`${file}.sha256`, sha256);
// release.mjs가 이 dmg를 어느 커밋으로 만들었는지 확인할 때 읽는다.
fs.writeFileSync(path.join(release, "build.json"), `${JSON.stringify({ ...built, sha256: sha256.split(/\s+/)[0] }, null, 2)}\n`);

console.log(`→ ${path.relative(repo, file)} (${(fs.statSync(file).size / 1e6).toFixed(0)}MB, 버전 ${built.version}, 커밋 ${built.commit})`);
console.log(`  sha256 ${sha256.split(/\s+/)[0]}`);
