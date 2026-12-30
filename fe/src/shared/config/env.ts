export const env = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? "http://localhost:18300/api",
  /**
   * 패키지된 데스크톱 앱 빌드(`VITE_API_BASE_URL=desktop`). 화면은 localscribe://app에서 뜨고
   * API base를 런타임에 `localscribe://app/__api`로 받는다 — `shared/api/api-base.ts`.
   */
  desktopApi: import.meta.env.VITE_API_BASE_URL === "desktop",
} as const;
