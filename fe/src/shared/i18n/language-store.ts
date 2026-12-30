import {
  isUiLanguage,
  pickUiLanguage,
  type UiLanguage,
} from "@localscribe/contracts";

/**
 * 화면 언어 — 첫 값을 정하고, 바뀌면 <html lang>과 구독자(i18n)에게 알리고, desktop main과 주고받는다.
 * 모양은 shared/lib/theme.ts의 저장소를 따른다.
 *
 * 원본이 둘이다. desktop 안에서는 main(ui-language.json)이 원본이고 이 저장소는 캐시다 — main이 준 값(show)을
 * localStorage에 적어 두어, ⌘R로 ?lang 없는 URL이 다시 떠도 같은 언어로 뜬다. 브라우저 단독에서는 localStorage가
 * 원본이고, 사람이 고를 때만 쓴다(그 전에는 기기 언어를 따른다).
 */
export const UI_LANGUAGE_STORAGE_KEY = "localscribe:ui-language";

export interface LanguageEnv {
  /** `location.search` — desktop main이 첫 로드에 `?lang=`을 붙인다. */
  search(): string;
  /** 던질 수 있다 — 사이트 데이터가 막힌 브라우저. */
  readStored(): string | null;
  /** 던질 수 있다. */
  writeStored(v: string): void;
  systemLanguages(): readonly string[];
  apply(lang: UiLanguage): void;
}

export function resolveInitialLanguage(env: LanguageEnv): UiLanguage {
  const fromQuery = new URLSearchParams(env.search()).get("lang");
  if (isUiLanguage(fromQuery)) return fromQuery;
  try {
    const stored = env.readStored();
    if (isUiLanguage(stored)) return stored;
  } catch {
    // 막힌 저장소 — 기기 언어로 간다.
  }
  return pickUiLanguage(env.systemLanguages());
}

/** main이 부르는 두 함수 (desktop windows/language-bridge.ts). 렌더러가 먼저 여는 채널이 아니다. */
export interface UiLanguageBridge {
  /** main이 확정한 값. */
  show(lang: unknown): void;
  next(): Promise<UiLanguage>;
}

export function createLanguageStore(env: LanguageEnv) {
  const loaded = resolveInitialLanguage(env);
  let language = loaded;
  let reload: ((lang: UiLanguage) => void) | undefined;
  const listeners = new Set<() => void>();
  // main이 묻지 않는 동안(브라우저 단독, 붙기 전) 고른 값을 다 쌓아 두면
  // 나중에 main이 옛 값들을 차례로 받아 저장·메뉴 재구성을 헛돈다.
  let queued: UiLanguage | null = null;
  const waiting: Array<(lang: UiLanguage) => void> = [];

  const persist = (next: UiLanguage) => {
    try {
      env.writeStored(next);
    } catch {
      // 저장 실패 — 이번 세션에는 적용된다. 다음 실행은 ?lang 또는 기기 언어로 뜬다.
    }
  };

  const set = (next: UiLanguage) => {
    if (next === language) return;
    language = next;
    env.apply(next);
    listeners.forEach((l) => l());
  };

  // 문구 상수는 불러올 때 언어가 정해지므로 바뀐 언어로 창을 다시 부른다.
  const settled = () => {
    if (language !== loaded) reload?.(language);
  };

  return {
    getSnapshot: (): UiLanguage => language,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    choose(next: UiLanguage): void {
      persist(next);
      set(next);
      const resolve = waiting.shift();
      if (resolve !== undefined) {
        // main이 값을 저장하고 `show`로 답한 뒤에 다시 부른다 — 먼저 부르면 이 답이 창과 함께 사라진다.
        resolve(next);
        return;
      }
      queued = next;
      settled();
    },
    bridge: {
      show(raw: unknown): void {
        if (!isUiLanguage(raw)) return;
        persist(raw);
        set(raw);
        settled();
      },
      next(): Promise<UiLanguage> {
        if (queued !== null) {
          const v = queued;
          queued = null;
          return Promise.resolve(v);
        }
        return new Promise((resolve) => waiting.push(resolve));
      },
    } satisfies UiLanguageBridge,
    /** 한 번만 부른다(main.tsx). 첫 값을 <html lang>에 적고, 언어가 바뀌면 `onReload`를 부른다. */
    start(onReload?: (lang: UiLanguage) => void): void {
      reload = onReload;
      env.apply(language);
    },
  };
}

export type LanguageStore = ReturnType<typeof createLanguageStore>;

/** `?lang=`이 저장값보다 먼저이므로 주소의 값도 함께 바꾼다. */
export function reloadInLanguage(lang: UiLanguage, w: Window = window): void {
  const url = new URL(w.location.href);
  url.searchParams.set("lang", lang);
  w.location.replace(url.href);
}

export function browserLanguageEnv(w: Window = window): LanguageEnv {
  return {
    search: () => w.location.search,
    readStored: () => w.localStorage.getItem(UI_LANGUAGE_STORAGE_KEY),
    writeStored: (v) => w.localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, v),
    systemLanguages: () =>
      w.navigator.languages?.length
        ? w.navigator.languages
        : [w.navigator.language],
    apply: (lang) => {
      w.document.documentElement.lang = lang;
    },
  };
}
