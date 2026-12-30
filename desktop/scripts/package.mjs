// desktop/scripts/package.mjs
// 앱을 만든다: 함께 싣는 프로그램 준비 → 화면·API 빌드 → electron-builder → 서명 → 점검.
// 결과는 out/mac-arm64/LocalScribe.app이다. dmg는 dmg.mjs가, GitHub에 올리는 일은 release.mjs가 맡는다.
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { machOFiles } from "./lib/macho.mjs";
import { assertNotaryLogin, notarize, notaryLogin } from "./lib/notarize.mjs";
import { codesign, loadSigning, useIdentity, withoutTeam } from "./lib/signing.mjs";
import { git } from "./lib/source.mjs";

const desktop = path.resolve(import.meta.dirname, "..");
const repo = path.resolve(desktop, "..");
const apiTree = path.join(desktop, "build", "api");
const desktopPkg = JSON.parse(fs.readFileSync(path.join(desktop, "package.json"), "utf8"));

// 서명과 공증을 할 수 있는지 빌드 전에 확인한다. 끝에서 알면 그때까지의 시간이 날아간다.
const signing = loadSigning(desktop);
useIdentity(repo, signing);
if (!withoutTeam(signing)) assertNotaryLogin(notaryLogin(repo, signing.notaryProfile));

function run(cmd, args, cwd = repo, extraEnv = {}) {
  console.log(`$ ${cmd} ${args.join(" ")}`);
  execFileSync(cmd, args, { cwd, stdio: "inherit", env: { ...process.env, ...extraEnv } });
}

// ── 1. 함께 싣는 프로그램 ─────────────────────────────────────────────────────
// 각 스크립트는 desktop/build/<이름>에 결과를 놓고, electron-builder가 build/를 통째로 Resources에 싣는다.
// 캐시(.cache)가 있으면 복사만 한다. 하나라도 실패하면 여기서 멈춘다. 빠진 채 만들면 앱을 켠 뒤에야 드러난다.
for (const name of [
  "postgres", //     내장 데이터베이스 (pgvector·pg_bigm 포함)
  "python", //       Python과 워커
  "ffmpeg",
  "models", //       화자 분리 모델. 체크섬이 models-checksums.txt와 다르면 멈춘다
  "cli", //          localscribe 명령. 앱의 Electron을 Node로 쓰므로 Mach-O가 없다
  "system-audio", // 시스템 오디오·마이크 감시 도우미
  "llm", //          요약 엔진
  "licenses", //     위 프로그램들의 사용 조건
]) {
  run("bash", [path.join("scripts", `build-${name}.sh`)], desktop);
}

// ── 2. 앱 본체, API, 화면 ─────────────────────────────────────────────────────
// electron-builder는 dist/를 있는 그대로 싣는다. 지우고 컴파일하지 않으면 옛 결과나 지운 모듈이 섞인다.
fs.rmSync(path.join(desktop, "dist"), { recursive: true, force: true });
run("pnpm", ["--filter", "localscribe-desktop", "run", "compile"]);
run("pnpm", ["--filter", "localscribe-be", "run", "build"]);
// "desktop"은 화면이 localscribe://app에서 뜨고 API를 localscribe://app/__api로 부른다는 뜻이다.
// fe/.env에 절대 URL이 있어도 셸 환경변수가 이긴다.
run("pnpm", ["--filter", "localscribe-fe", "run", "build"], repo, { VITE_API_BASE_URL: "desktop" });

fs.rmSync(apiTree, { recursive: true, force: true });
// inject-workspace-packages가 없으면 pnpm이 ERR_PNPM_DEPLOY_NONINJECTED_WORKSPACE로 거절한다.
run("pnpm", [
  "--filter=localscribe-be",
  "--prod",
  "--config.inject-workspace-packages=true",
  "deploy",
  path.relative(repo, apiTree),
]);

// 화면은 deploy 뒤에 넣는다. nest build가 dist를 비울 수 있다.
const publicDir = path.join(apiTree, "dist", "public");
fs.rmSync(publicDir, { recursive: true, force: true });
fs.cpSync(path.join(repo, "fe", "dist"), publicDir, { recursive: true });
console.log(`SPA copied into ${path.relative(repo, publicDir)}`);

// ── 3. 만든 사람의 경로를 지운다 ──────────────────────────────────────────────
// pnpm deploy는 워크스페이스 패키지를 이 컴퓨터의 절대 경로(file://…)로 적는다. 실행할 때 읽지 않는 기록이라
// 지우거나 고쳐도 된다. 남으면 check-bundle.mjs가 잡아낸다.
fs.rmSync(path.join(apiTree, "pnpm-lock.yaml"), { force: true });
const apiPkgPath = path.join(apiTree, "package.json");
const apiPkg = JSON.parse(fs.readFileSync(apiPkgPath, "utf8"));
for (const [name, spec] of Object.entries(apiPkg.dependencies ?? {})) {
  if (name.startsWith("@localscribe/") && typeof spec === "string" && spec.startsWith(`${name}@file:`)) {
    apiPkg.dependencies[name] = "workspace:*";
  }
}
fs.writeFileSync(apiPkgPath, `${JSON.stringify(apiPkg, null, 2)}\n`);

// node_modules/.bin의 셸 스크립트에도 절대 경로가 들어 있다. API는 require()로만 모듈을 찾아 쓰지 않는다.
const apiNodeModules = path.join(apiTree, "node_modules");
run("find", [apiNodeModules, "-name", ".bin", "-type", "d", "-prune", "-exec", "rm", "-rf", "{}", "+"], desktop);
fs.rmSync(path.join(apiNodeModules, ".pnpm", "lock.yaml"), { force: true });
fs.rmSync(path.join(apiNodeModules, ".modules.yaml"), { force: true });

// 폴더 이름에도 같은 경로가 남는다(@localscribe+contracts@file++++Users+이름+…). 앞부분만 남기고 링크를 고친다.
const pnpmStore = path.join(apiNodeModules, ".pnpm");
const renamed = new Map(
  fs.readdirSync(pnpmStore).filter((name) => name.includes("@file+")).map((name) => [name, name.split("@file+")[0]]),
);
for (const [from, to] of renamed) fs.renameSync(path.join(pnpmStore, from), path.join(pnpmStore, to));
const links = execFileSync("find", [apiNodeModules, "-type", "l", "-lname", "*@file+*"], { encoding: "utf8" });
for (const link of links.split("\n").filter(Boolean)) {
  const target = fs.readlinkSync(link).split("/").map((part) => renamed.get(part) ?? part).join("/");
  fs.unlinkSync(link);
  fs.symlinkSync(target, link);
}

// ── 4. 빌드 표시 ──────────────────────────────────────────────────────────────
// 앱은 이 값을 지난번 실행의 값과 비교해, 다르면 회의록을 백업하고 나서 데이터베이스를 고친다. 버전만으로는 같은
// 버전의 다른 빌드를 구별하지 못해 커밋을 함께 적는다. 커밋하지 않은 변경이 있으면 -dirty를 붙인다.
const commit = git(repo, "rev-parse", "--short=12", "HEAD");
if (!/^[0-9a-f]{12}$/.test(commit)) throw new Error(`git 커밋을 읽지 못했습니다: ${JSON.stringify(commit)}`);
const dirty = git(repo, "status", "--porcelain", "--", "desktop", "be", "fe", "packages", "cli") !== "";
const buildInfo = { version: desktopPkg.version, commit: dirty ? `${commit}-dirty` : commit };
fs.writeFileSync(path.join(desktop, "build", "build-info.json"), `${JSON.stringify(buildInfo)}\n`);

run("pnpm", ["exec", "electron-builder", "--dir"], desktop);

const appPath = path.join(desktop, "out", "mac-arm64", "LocalScribe.app");
const resources = path.join(appPath, "Contents", "Resources");

// Electron과 Chromium의 사용 조건은 electron-builder가 받은 압축 파일에만 있고 .app에는 들어오지 않는다.
const electronCache = path.join(os.homedir(), "Library", "Caches", "electron");
const electronZip = fs.readdirSync(electronCache)
  .map((dir) => path.join(electronCache, dir, `electron-v${desktopPkg.devDependencies.electron}-darwin-arm64.zip`))
  .find((file) => fs.existsSync(file));
if (electronZip === undefined) throw new Error(`Electron 압축 파일을 찾지 못했다: ${electronCache}`);
for (const [name, out] of [["LICENSE", "Electron.txt"], ["LICENSES.chromium.html", "Chromium.html"]]) {
  const text = execFileSync("unzip", ["-p", electronZip, name], { maxBuffer: 64 * 1024 * 1024 });
  fs.writeFileSync(path.join(resources, "licenses", out), text);
}

// ── 5. 서명 ───────────────────────────────────────────────────────────────────
// electron-builder는 서명하지 않는다(electron-builder.yml의 identity: null). 그대로 두면 Electron의 서명이 남아,
// macOS가 이 앱을 다른 Electron 앱과 같은 앱으로 보고 마이크 권한을 함께 쓴다.
//
// 안쪽을 먼저 서명한다. .app 서명이 Resources를 봉인하므로 순서가 바뀌면 codesign --verify가 깨진다.
//
// entitlements는 두 벌이다.
//   - python·ffmpeg: 남이 서명한 .so를 불러오고(disable-library-validation), numba의 LLVM이 실행 메모리를 잡는다
//     (allow-unsigned-executable-memory). 하나라도 없으면 dyld가 멈추거나 SIGKILL로 죽는다.
//   - LocalScribe.app: 거기에 allow-jit을 더한다. 없으면 V8이 메모리를 예약하지 못해 rc=133으로 끝난다.
// 나머지(postgres, Frameworks, 도우미, 요약 엔진)는 entitlements가 없다. .app의 --deep은 중첩 번들 밖에 흩어진
// 파일(libffmpeg.dylib, ShipIt 등)을 건너뛰므로 Frameworks도 따로 서명한다.
const pythonEnts = path.join(desktop, "build-resources", "entitlements.python.plist");
const macEnts = path.join(desktop, "build-resources", "entitlements.mac.plist");

function signAll(label, targets, entitlements = null) {
  if (targets.length === 0) throw new Error(`서명 대상이 없다: ${label}`);
  console.log(`$ codesign --sign ${signing.identity} — ${label} ${targets.length}개`);
  // 인자 길이 한계를 넘지 않게 나눠 부른다.
  for (let i = 0; i < targets.length; i += 200) codesign(signing.identity, entitlements, targets.slice(i, i + 200));
}

const inside = (...parts) => path.join(resources, ...parts);
signAll("Resources/python", machOFiles(inside("python")), pythonEnts);
signAll("Resources/ffmpeg", fs.readdirSync(inside("ffmpeg", "bin")).map((f) => inside("ffmpeg", "bin", f)), pythonEnts);
signAll("Resources/postgres", machOFiles(inside("postgres")));
signAll("Contents/Frameworks", machOFiles(path.join(appPath, "Contents", "Frameworks")));
signAll("Resources/system-audio", ["localscribe-system-audio", "localscribe-mic-watch"].map((f) => inside("system-audio", f)));
signAll("Resources/llm", ["TurboFieldfareServer", "TurboFieldfareRepack"].map((f) => inside("llm", f)));
codesign(signing.identity, macEnts, [appPath], { extra: ["--deep"] });

run("node", [path.join("scripts", "check-bundle.mjs")], desktop);

// ── 6. 공증 (Apple 인증서가 있을 때만) ────────────────────────────────────────
// notarytool은 폴더를 받지 않아 zip으로 제출한다. 결과는 .app에 붙여야 dmg에서 꺼낸 앱이 인터넷 없이도 열린다.
if (!withoutTeam(signing)) {
  const zip = path.join(desktop, "out", "LocalScribe.zip");
  run("ditto", ["-c", "-k", "--keepParent", appPath, zip], desktop);
  try {
    notarize(zip, appPath, notaryLogin(repo, signing.notaryProfile));
  } finally {
    fs.rmSync(zip, { force: true });
  }
  run("node", [path.join("scripts", "check-bundle.mjs")], desktop);
}
