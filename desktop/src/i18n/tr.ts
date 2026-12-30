import { EN } from "./en";
import type { UiLanguage } from "./locale";

/**
 * 앱 본체의 화면 문구. 코드에는 한국어 문장을 그대로 적고, 영어 화면에서는 `en.ts`에서 같은 문장을 찾아 쓴다.
 * 값이 들어갈 자리는 `{0}`, `{1}`로 적는다. 영어 문장에서 `{0|minute|minutes}`는 값이 1이면 앞, 아니면 뒤 낱말이다.
 *
 * 화면 언어는 실행 중에도 바뀐다. 모듈 상수는 불러올 때 한 번만 계산되므로 `text()`로 표시만 해 두고, 쓰는 자리에서
 * `tr()`로 감싼다. 로그에만 남는 문장은 감싸지 않는다.
 */
const SLOT = /\{(\d+)(?:\|([^|}]*)\|([^}]*))?\}/g;

let current: () => UiLanguage = () => "ko";

/** main.ts가 한 번 부른다. */
export function setLanguageSource(source: () => UiLanguage): void {
  current = source;
}

export const uiLanguage = (): UiLanguage => current();

export const dateLocale = (): string => (current() === "ko" ? "ko-KR" : "en-US");

export function tr(source: string, ...values: (string | number)[]): string {
  const pattern = current() === "ko" ? source : (EN[source] ?? source);
  if (values.length === 0) return pattern;
  return pattern.replace(SLOT, (_, i: string, one?: string, many?: string) => {
    const value = values[Number(i)];
    return one === undefined ? String(value) : Number(value) === 1 ? one : (many as string);
  });
}

/** 상수로 적어 둔 화면 문구라는 표시. 값은 그대로다. */
export const text = <T extends string>(source: T): T => source;
