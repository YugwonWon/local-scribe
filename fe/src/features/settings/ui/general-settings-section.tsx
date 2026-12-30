import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import {
  UI_LANGUAGES,
  isUiLanguage,
  type UiLanguage,
} from "@localscribe/contracts";
import { languageStore, useUiLanguage } from "@/shared/i18n";
import { Button } from "@/shared/ui/button";
import { Card } from "@/shared/ui/card";
import {
  getUnfinishedLiveCapture,
  isLiveStarting,
  liveSessionVersion,
  subscribeLiveSession,
} from "@/features/meeting/lib/live-session";
import { openSetup } from "@/features/setup/lib/setup-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";

/** 각 언어의 자기 이름. 사전에 두지 않는다 — 어느 화면 언어에서도 같은 글자여야 한다. */
const AUTONYMS: Record<UiLanguage, string> = {
  ko: "한국어",
  en: "English",
};

export function GeneralSettingsSection() {
  const { t } = useTranslation("settings");
  const language = useUiLanguage();
  // 언어를 바꾸면 창을 다시 불러와 녹음이 끊긴다.
  useSyncExternalStore(subscribeLiveSession, liveSessionVersion);
  const recording = !!getUnfinishedLiveCapture() || isLiveStarting();
  return (
    <section aria-labelledby="settings-general">
      <Card className="flex flex-col gap-5">
        <header className="flex flex-col gap-1">
          <h2
            id="settings-general"
            className="text-h2 font-semibold text-foreground"
          >
            {t("general.title")}
          </h2>
          <p className="text-sm text-[color:var(--text-muted)]">
            {t("general.description")}
          </p>
        </header>
        <div className="flex flex-col gap-1.5">
          <span
            id="settings-display-language"
            className="text-sm font-medium text-[color:var(--text-secondary)]"
          >
            {t("general.displayLanguage.label")}
          </span>
          <Select
            value={language}
            disabled={recording}
            onValueChange={(v) => {
              if (isUiLanguage(v)) languageStore.choose(v);
            }}
          >
            <SelectTrigger aria-labelledby="settings-display-language">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {UI_LANGUAGES.map((lang) => (
                <SelectItem key={lang} value={lang}>
                  {AUTONYMS[lang]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-[color:var(--text-muted)]">
            {recording
              ? t("general.displayLanguage.recording")
              : t("general.displayLanguage.hint")}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium text-[color:var(--text-secondary)]">
              {t("general.setup.label")}
            </span>
            <span className="text-xs text-[color:var(--text-muted)]">
              {t("general.setup.hint")}
            </span>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={openSetup}
          >
            {t("general.setup.button")}
          </Button>
        </div>
      </Card>
    </section>
  );
}
