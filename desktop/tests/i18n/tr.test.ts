import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { CAUSE_IDS, CAUSES, causeIn } from "../../src/diagnostics/causes";
import { EN } from "../../src/i18n/en";
import { setLanguageSource, tr } from "../../src/i18n/tr";
import { newerDialogOptions } from "../../src/update/dialogs";
import { HINTS } from "../../src/windows/shell-hints";

const SRC = join(__dirname, "../../src");
const HANGUL = /[가-힣]/;

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : [],
  );
}

/** 화면 문구만 만드는 파일. 여기서는 로그에 넘기는 문장을 뺀 모든 한국어가 `tr()`·`text()` 안에 있어야 한다. */
const SCREEN_ONLY = [
  "app/install-offer.ts",
  "app/restore-flow.ts",
  "diagnostics/causes.ts",
  "update/dialogs.ts",
  "windows/renderer-recovery.ts",
  "windows/shell-hints.ts",
  "windows/shell-window.ts",
  "windows/status-actions.ts",
  "windows/status-view.ts",
];

const used = new Set<string>();
const bare: string[] = [];
for (const file of walk(SRC)) {
  const rel = file.slice(SRC.length + 1);
  if (rel.startsWith("i18n/")) continue;
  const sf = ts.createSourceFile(rel, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const visit = (n: ts.Node, logged: boolean): void => {
    const callee = ts.isCallExpression(n) ? n.expression.getText() : "";
    if (/^(tr|text)$/.test(callee)) {
      const [first] = (n as ts.CallExpression).arguments;
      if (first !== undefined && ts.isStringLiteralLike(first)) used.add(first.text);
    } else if (
      !logged &&
      SCREEN_ONLY.includes(rel) &&
      (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) &&
      HANGUL.test(n.text) &&
      !(ts.isCallExpression(n.parent) && /^(tr|text)$/.test(n.parent.expression.getText()))
    ) {
      bare.push(`${rel}: ${n.text}`);
    }
    ts.forEachChild(n, (c) => visit(c, logged || /(^|\.)log$/.test(callee)));
  };
  visit(sf, false);
}

afterEach(() => setLanguageSource(() => "ko"));

describe("화면 문구", () => {
  it("쓰는 문장마다 영어가 있고, 쓰지 않는 문장은 사전에 없다", () => {
    expect([...used].filter((k) => !(k in EN))).toEqual([]);
    expect(Object.keys(EN).filter((k) => !used.has(k))).toEqual([]);
    expect(Object.values(EN).filter((v) => HANGUL.test(v))).toEqual([]);
  });

  it("값이 들어갈 자리는 두 언어에서 같다", () => {
    const slots = (s: string) => [...new Set([...s.matchAll(/\{(\d+)/g)].map((m) => m[1]))].sort();
    for (const [k, v] of Object.entries(EN)) expect([k, slots(v)]).toEqual([k, slots(k)]);
  });

  it("화면 문구만 만드는 파일의 한국어는 모두 tr()·text()로 감싼다", () => {
    expect(bare).toEqual([]);
  });

  it("언어가 바뀌면 바로 그 언어로 나온다 — 상수로 둔 버튼도 같다", () => {
    let lang: "ko" | "en" = "ko";
    setLanguageSource(() => lang);
    expect(newerDialogOptions("1.0.0", "1.1.0").buttons).toEqual(["다운로드 페이지 열기", "나중에", "이 버전 건너뛰기"]);
    lang = "en";
    expect(newerDialogOptions("1.0.0", "1.1.0")).toMatchObject({
      message: "LocalScribe 1.1.0 is available",
      buttons: ["Open download page", "Later", "Skip this version"],
    });
  });

  it("값이 1이면 단수, 아니면 복수로 적는다", () => {
    setLanguageSource(() => "en");
    expect(tr("재시작 {0}회", 1)).toBe("Restarted 1 time");
    expect(tr("재시작 {0}회", 3)).toBe("Restarted 3 times");
  });
});

describe("원인 문구", () => {
  // 원인마다 인자의 모양이 달라 숫자·문자열·목록을 모두 받는 값으로 채운다.
  const sample = (id: (typeof CAUSE_IDS)[number]): string => {
    const { text } = CAUSES[id] as { text: string | ((...args: unknown[]) => string) };
    if (typeof text === "string") return text;
    const lists = ["externalWorker", "pgBundleMissing", "migrationUnknown", "writersAlive"];
    return text(...(lists.includes(id) ? [[7, 8]] : [3, "a", "b", 4]));
  };

  it.each(["ko", "en"] as const)("%s 문구를 자기 원인으로 알아본다", (lang) => {
    setLanguageSource(() => lang);
    for (const id of CAUSE_IDS) expect([id, causeIn(sample(id))]).toEqual([id, id]);
  });

  it("영어 화면에는 원인도 안내도 한국어가 없다", () => {
    setLanguageSource(() => "en");
    for (const id of CAUSE_IDS) expect(sample(id)).not.toMatch(HANGUL);
    for (const hint of Object.values(HINTS).flatMap((h) => (h === null ? [] : typeof h === "string" ? [h] : Object.values(h))))
      expect(tr(hint)).not.toMatch(HANGUL);
  });
});
