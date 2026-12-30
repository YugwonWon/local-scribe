import { tr } from "@/shared/i18n/tr";
export function NotFoundPage() {
  return (
    <main className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-foreground">
      <h1 className="text-3xl font-bold">404</h1>
      <p className="text-sm text-[color:var(--text-muted)]">
        {tr("페이지를 찾을 수 없습니다. 왼쪽에서 회의를 선택해 주세요.")}
      </p>
    </main>
  );
}
