import { useEffect, useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router";
import { router } from "@/app/router";
import { connectDesktopBridge } from "@/features/meeting/lib/desktop-bridge";
import { SetupWizard } from "@/features/setup/ui/setup-wizard";
import { onApiBaseChange } from "@/shared/api/api-base";
import { ReconnectBanner } from "@/shared/ui/reconnect-banner";
import { createQueryClient } from "@/shared/api/query-client";
import { env } from "@/shared/config/env";
import { Toaster } from "@/shared/ui/toaster";

export function AppProviders() {
  const [queryClient] = useState(createQueryClient);

  // 데스크톱 다리가 라우터·쿼리 캐시를 쓰게 꽂는다. 라우터는 lib가 아니라 여기서 넘긴다.
  useEffect(() => {
    connectDesktopBridge({
      navigate: (path) => void router.navigate(path),
      invalidateMeetings: () =>
        void queryClient.invalidateQueries({ queryKey: ["meetings"] }),
    });
  }, [queryClient]);

  // 데스크톱: API가 재시작해 base·instance가 바뀌면 화면 전체를 새 API로 다시 받는다.
  useEffect(
    () =>
      env.desktopApi
        ? onApiBaseChange(() => void queryClient.invalidateQueries())
        : undefined,
    [queryClient],
  );

  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
      {env.desktopApi ? <ReconnectBanner /> : null}
      <SetupWizard autoOpen={env.desktopApi} />
    </QueryClientProvider>
  );
}
