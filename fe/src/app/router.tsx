import { createElement, lazy, Suspense, type ComponentType } from "react";
import { createBrowserRouter, type RouteObject } from "react-router";

import { AppShell } from "@/app/app-shell";
import { RouteErrorPage } from "@/app/route-error";
import { IndexRoute } from "@/pages/index-route";
import { NotFoundPage } from "@/pages/not-found";
import { tr } from "@/shared/i18n/tr";

// 셸(AppShell·LeftNav·인덱스)은 모든 화면에서 필요하므로 eager. 나머지 뷰는
// 각자 청크로 분리해 필요할 때 받는다. fallback은 위 막대 아래 남은 자리를 채운다.
function lazyRoute(loader: () => Promise<{ default: ComponentType }>) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <span
            role="status"
            aria-label={tr("로딩 중")}
            className="size-5 animate-spin rounded-full border-2 border-[color:var(--text-muted)] border-r-transparent"
          />
        </div>
      }
    >
      {createElement(lazy(loader))}
    </Suspense>
  );
}

export const routes: RouteObject[] = [
  {
    path: "/",
    element: <AppShell />,
    // 셸 자체가 깨졌을 때의 마지막 방어선 — 셸 없이 전체 화면으로 그린다.
    errorElement: <RouteErrorPage standalone />,
    children: [
      {
        // 하위 화면의 렌더 예외는 여기서 잡는다 — 셸(LeftNav)이 남아 다른 화면으로 갈 수
        // 있고, 녹음 중이면 오류 화면이 종료를 맡는다.
        errorElement: <RouteErrorPage />,
        children: [
          { index: true, element: <IndexRoute /> },
          {
            path: "meetings",
            element: lazyRoute(() =>
              import("@/pages/meeting-list").then((m) => ({
                default: m.MeetingListPage,
              })),
            ),
          },
          {
            path: "folders/:folderId",
            element: lazyRoute(() =>
              import("@/pages/meeting-list").then((m) => ({
                default: m.MeetingListPage,
              })),
            ),
          },
          {
            path: "meetings/:meetingId",
            element: lazyRoute(() =>
              import("@/pages/meeting").then((m) => ({
                default: m.MeetingRoute,
              })),
            ),
          },
          {
            path: "lenses/:kind",
            element: lazyRoute(() =>
              import("@/pages/lens").then((m) => ({ default: m.LensView })),
            ),
          },
          {
            path: "saved-utterances",
            element: lazyRoute(() =>
              import("@/pages/saved-utterances").then((m) => ({
                default: m.SavedUtterancesPage,
              })),
            ),
          },
          {
            path: "speakers",
            element: lazyRoute(() =>
              import("@/pages/speakers").then((m) => ({
                default: m.SpeakersPage,
              })),
            ),
          },
          {
            path: "settings",
            element: lazyRoute(() =>
              import("@/pages/settings").then((m) => ({
                default: m.SettingsPage,
              })),
            ),
          },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
