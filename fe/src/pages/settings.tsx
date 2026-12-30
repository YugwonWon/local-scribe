import { Card } from "@/shared/ui/card";
import { PageHeader } from "@/shared/ui/page-header";
import { useCapabilities } from "@/features/settings/api/settings";
import { ProcessingSettingsForm } from "@/features/settings/ui/processing-settings-form";
import { GeneralSettingsSection } from "@/features/settings/ui/general-settings-section";
import { SharedLinksSection } from "@/features/share/ui/shared-links-section";
import { IntegrationsSection } from "@/features/integrations/ui/integrations-section";
import { ModelsCard } from "@/features/models/ui/models-card";
import { tr, trx } from "@/shared/i18n/tr";

/**
 * /settings — 처리 설정. 섹션(일반 · 처리 방식 · 모델 · 연동 · 공유 링크)은 같은 틀을 쓴다: 카드
 * 한 장, `h2` 제목(`text-h2`), 한 줄 설명. 내 머신은 프리셋을 고르는 근거라 처리 방식 섹션 안의 한 줄이다.
 */
export function SettingsPage() {
  return (
    <main className="min-h-0 flex-1 overflow-y-auto px-8 pt-6 pb-10 text-foreground">
      <div className="flex max-w-4xl flex-col gap-6">
        <PageHeader
          title={tr("처리 설정")}
          description={tr("회의 처리 방식과 사용할 모델을 관리합니다")}
        />

        <GeneralSettingsSection />

        <section aria-labelledby="settings-processing">
          <Card className="flex flex-col gap-5">
            <header className="flex flex-col gap-1">
              <h2
                id="settings-processing"
                className="text-h2 font-semibold text-foreground"
              >
                {tr("처리 방식")}
              </h2>
              <p className="text-sm text-[color:var(--text-muted)]">
                {tr(
                  "이 Mac의 성능에 맞춰 음성·언어 모델과 GPU 사용 방식을 선택합니다.",
                )}
              </p>
            </header>
            <MachineLine />
            <ProcessingSettingsForm />
          </Card>
        </section>
        <ModelsCard />
        <IntegrationsSection />
        <SharedLinksSection />
      </div>
    </main>
  );
}

/** 처리 방식 섹션의 "내 머신" 한 줄. 추천 프리셋은 카드의 "권장" 배지가 말하므로 여기서 되풀이하지 않는다. */
function MachineLine() {
  const { data: caps } = useCapabilities();
  if (!caps) {
    return (
      <p role="status" className="text-sm text-[color:var(--text-muted)]">
        {tr("이 Mac의 사양을 확인하는 중…")}
      </p>
    );
  }
  return (
    <p className="text-sm text-[color:var(--text-secondary)]">
      {trx(
        "이 Mac: {0}",
        <span className="text-foreground">
          {trx(
            "{0} · 메모리 {1} GB",
            caps.chip ?? `${caps.platform} / ${caps.arch}`,
            caps.memory_gb,
          )}
        </span>,
      )}
    </p>
  );
}
