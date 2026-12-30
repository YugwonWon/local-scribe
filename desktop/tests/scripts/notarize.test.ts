// tests/scripts/notarize.test.ts
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { notaryLogin } from "../../scripts/lib/notarize.mjs";

const repos: string[] = [];
function repoWith(notary?: string): string {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "notarize-"));
  repos.push(repo);
  fs.mkdirSync(path.join(repo, ".tools", "signing"), { recursive: true });
  if (notary !== undefined) fs.writeFileSync(path.join(repo, ".tools", "signing", "notary.json"), notary);
  return repo;
}
afterEach(() => {
  for (const repo of repos.splice(0)) fs.rmSync(repo, { recursive: true, force: true });
});

describe("notaryLogin", () => {
  it("notary.json이 없으면 키체인의 프로필을 쓴다", () => {
    expect(notaryLogin(repoWith(), "localscribe")).toEqual(["--keychain-profile", "localscribe"]);
  });

  it("notary.json이 있으면 그 옆의 API 키 파일을 쓴다", () => {
    const repo = repoWith(JSON.stringify({ key: "AuthKey_ABCDE12345.p8", keyId: "ABCDE12345", issuer: "issuer-id" }));
    expect(notaryLogin(repo, "localscribe")).toEqual([
      "--key", path.join(repo, ".tools", "signing", "AuthKey_ABCDE12345.p8"), "--key-id", "ABCDE12345", "--issuer", "issuer-id",
    ]);
  });

  it("빠진 값이 있으면 던진다", () => {
    expect(() => notaryLogin(repoWith(JSON.stringify({ key: "a.p8", keyId: "" })), "localscribe")).toThrow(/keyId/);
  });
});
