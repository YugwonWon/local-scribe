/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
}

/** 앱 버전. vite.config.ts가 desktop/package.json에서 읽어 넣는다. */
declare const __APP_VERSION__: string;
