// desktop/scripts/lib/source.mjs
// 만든 앱이 지금 커밋의 코드와 같은지 본다. dmg.mjs와 release.mjs가 함께 쓴다.
import { execFileSync } from "node:child_process";

export const git = (repo, ...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();

/** 앱에 들어가지 않는 파일. 앱을 만든 뒤 이것만 고쳤으면 다시 만들 필요가 없다. */
const DOCUMENTS = ["README.md", "README.ko.md", "CHANGELOG.md", "docs", ".github"].map((p) => `:(exclude)${p}`);

/** 앱을 만든 커밋 뒤로 바뀐 파일 이름. 없으면 빈 문자열이다. */
export const changedSince = (repo, commit) => git(repo, "diff", "--name-only", commit, "HEAD", "--", ".", ...DOCUMENTS);
