import { Fragment, createElement, type ReactNode } from "react";

import { EN } from "./en";
import { languageStore } from "./index";
import { SERVER_TEXTS } from "./server-texts";

/**
 * 화면 문구. 코드에는 한국어 문장을 그대로 적고, 영어 화면에서는 `en.ts`에서 같은 문장을 찾아 쓴다.
 * 값이 들어갈 자리는 `{0}`, `{1}`로 적는다. 영어 문장에서 `{0|meeting|meetings}`는 값이 1이면 앞, 아니면 뒤 낱말이다.
 * 같은 한국어가 자리에 따라 다른 영어여야 하면 뒤에 `##구분`을 붙인다. 화면에는 나오지 않는다.
 *
 * 언어를 바꾸면 창을 다시 불러온다(`main.tsx`). 그래서 모듈 상수에도 쓸 수 있다.
 */
const SLOT = /\{(\d+)(?:\|([^|}]*)\|([^}]*))?\}/g;

function pattern(text: string): string {
  const own = text.replace(/##.*$/, "");
  return languageStore.getSnapshot() === "ko" ? own : (EN[text] ?? own);
}

function split(text: string, values: readonly ReactNode[]): ReactNode[] {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const m of text.matchAll(SLOT)) {
    if (m.index > from) parts.push(text.slice(from, m.index));
    const value = values[Number(m[1])];
    parts.push(m[2] === undefined ? value : Number(value) === 1 ? m[2] : m[3]);
    from = m.index + m[0].length;
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

export function tr(
  text: string,
  ...values: (string | number | null | undefined)[]
): string {
  const source = pattern(text);
  return values.length === 0
    ? source
    : split(source, values)
        .map((p) => p ?? "")
        .join("");
}

const SERVER_PATTERNS = SERVER_TEXTS.filter((s) => s.includes("{0}")).map(
  (source) => ({
    source,
    match: new RegExp(
      `^${source
        .split(/\{\d+\}/)
        .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("([\\s\\S]*)")}$`,
    ),
  }),
);

/** API와 worker가 보내는 문구. 값이 이미 들어 있으므로 사전에 있는 문장의 모양과 맞춰 본다. */
export function trServer(message: string): string {
  for (const { source, match } of SERVER_PATTERNS) {
    const m = match.exec(message);
    if (m) return tr(source, ...m.slice(1));
  }
  return tr(message);
}

/** 값 자리에 화면 요소도 넣을 수 있다. */
export function trx(text: string, ...values: ReactNode[]): ReactNode {
  return createElement(Fragment, null, ...split(pattern(text), values));
}
