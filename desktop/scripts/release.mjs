// desktop/scripts/release.mjs
// `pnpm dmg`로 만든 설치 파일을 GitHub 릴리스로 올린다.
//
//   pnpm release             확인만 하고, 무엇을 올릴지 보여 준다
//   pnpm release --publish   올린다
//
// 태그는 v<desktop/package.json의 버전>이고, 릴리스 글은 CHANGELOG.md에서 그 버전의 절을 가져온다.
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { changedSince, git } from "./lib/source.mjs";

const repo = process.env.LOCALSCRIBE_REPO ?? path.resolve(import.meta.dirname, "..", "..");
const release = path.join(repo, "desktop", "out", "release");
const NAME = "LocalScribe.dmg";
const readJson = (...parts) => JSON.parse(fs.readFileSync(path.join(...parts), "utf8"));
const stop = (message) => {
  console.error(`release: ${message}`);
  process.exit(1);
};

const { version } = readJson(repo, "desktop", "package.json");
const tag = `v${version}`;
const slug = /github\.com[/:]([\w.-]+\/[\w-]+)/.exec(readJson(repo, "package.json").repository.url)[1];

if (git(repo, "status", "--porcelain") !== "") stop("커밋하지 않은 변경이 있습니다.");
const head = git(repo, "rev-parse", "HEAD");

for (const f of [NAME, `${NAME}.sha256`, "build.json"]) {
  if (!fs.existsSync(path.join(release, f))) stop(`${f} 파일이 없습니다. pnpm dmg를 먼저 실행해 주세요.`);
}
const built = readJson(release, "build.json");
if (built.version !== version) stop(`dmg는 ${built.version} 버전인데 지금은 ${version}입니다. pnpm dmg를 다시 실행해 주세요.`);
if (!/^[0-9a-f]{12}$/.test(built.commit)) stop(`커밋하지 않은 코드로 만든 dmg입니다(${built.commit}).`);
if (changedSince(repo, built.commit) !== "") stop(`dmg를 만든 뒤(${built.commit}) 코드가 바뀌었습니다. pnpm dmg를 다시 실행해 주세요.`);
if (spawnSync("shasum", ["-a", "256", "-c", `${NAME}.sha256`], { cwd: release }).status !== 0) stop("dmg가 sha256과 맞지 않습니다.");

const section = fs.readFileSync(path.join(repo, "CHANGELOG.md"), "utf8").split(/^## /m).find((s) => s.split(/[\s(]/, 1)[0] === version);
if (section === undefined) stop(`CHANGELOG.md에 "## ${version}" 절이 없습니다.`);
const notes = section.slice(section.indexOf("\n") + 1).trim();

const gh = (...args) => spawnSync("gh", args, { encoding: "utf8" });
if (gh("api", `repos/${slug}/commits/${head}`, "--silent").status !== 0) stop(`지금 커밋(${head.slice(0, 12)})이 GitHub에 없습니다. git push를 먼저 해 주세요.`);
if (gh("release", "view", tag, "--repo", slug).status === 0) stop(`${tag} 릴리스가 이미 있습니다. 버전을 올려 주세요.`);

console.log(`저장소  ${slug}\n태그    ${tag} → ${head.slice(0, 12)}\n파일    ${NAME} (sha256 ${built.sha256})\n\n${notes}\n`);
if (!process.argv.includes("--publish")) {
  console.log("확인만 했습니다. 올리려면 pnpm release --publish를 실행해 주세요.");
  process.exit(0);
}

const notesFile = path.join(release, "notes.md");
fs.writeFileSync(notesFile, `${notes}\n`);
execFileSync(
  "gh",
  ["release", "create", tag, path.join(release, NAME), path.join(release, `${NAME}.sha256`), "--repo", slug, "--target", head,
    "--title", `LocalScribe ${version}`, "--notes-file", notesFile, "--latest"],
  { stdio: "inherit" },
);
console.log(`내려받기: https://github.com/${slug}/releases/latest/download/${NAME}`);
