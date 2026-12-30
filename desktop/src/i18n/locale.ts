/**
 * 화면 언어 규칙 — `@localscribe/contracts`의 사본이다.
 *
 * 사본인 이유는 패키징이다 — main은 tsc로만 빌드하고, check-bundle이 runtime dependencies 0개·asar 안 node_modules
 * 없음을 단언한다. desktop이 contracts에서 더 가져올 것이 없어 사본을 정책으로 둔다. 두 벌이 어긋나면
 * tests/i18n/locale.test.ts가 잡는다.
 */
export const UI_LANGUAGES = ["ko", "en"] as const;
export type UiLanguage = (typeof UI_LANGUAGES)[number];

export function isUiLanguage(v: unknown): v is UiLanguage {
  return (UI_LANGUAGES as readonly unknown[]).includes(v);
}

/** 전사 모델이 언어를 정해 받을 수 있는 말. 그 밖의 언어를 쓰는 맥은 녹음마다 언어를 알아낸다(`auto`). */
const SPEECH_LANGUAGES = ["ko", "en", "ja", "zh"];

export function pickSpeechLanguage(locales: readonly string[]): string {
  const base = (locales[0] ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return SPEECH_LANGUAGES.includes(base) ? base : "auto";
}

export function pickUiLanguage(locales: readonly string[]): UiLanguage {
  for (const raw of locales) {
    const tag = raw.trim().toLowerCase();
    for (const lang of UI_LANGUAGES) {
      if (tag === lang || tag.startsWith(`${lang}-`) || tag.startsWith(`${lang}_`)) return lang;
    }
  }
  return "en";
}
