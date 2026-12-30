import * as React from "react";
import { TURBO_SUMMARY_MODEL } from "@localscribe/contracts";

import { isApiError } from "@/shared/api/client";
import { formatBytes } from "@/shared/lib/format-bytes";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { toast } from "@/shared/ui/use-toast";
import { Icon } from "@/features/meeting/ui/icons";
import {
  requestCaptureDevices,
  type CaptureDevices,
} from "@/features/meeting/lib/live-recorder";
import { useDownloadModel, useModels } from "@/features/models/api/models";
import { jobErrorText } from "@/features/models/lib/actions";
import { presetDownloadNeed } from "@/features/models/lib/preset-need";
import {
  currentSttBackend,
  rowLabelWithRole,
  statusText,
} from "@/features/models/lib/rows";
import type { ModelRow } from "@/features/models/api/types";
import {
  useCapabilities,
  useProcessingSettings,
  useUpdateProcessingSettings,
} from "@/features/settings/api/settings";
import type { PresetName } from "@/features/settings/api/types";
import {
  isSttLanguage,
  modelWithRole,
  PRESET_META,
  PRESET_ORDER,
} from "@/features/settings/lib/presets";

import { downloadPlan, neededModels } from "../lib/download-plan";
import { isSetupDone, markSetupDone, onOpenSetup } from "../lib/setup-state";
import { tr, trx } from "@/shared/i18n/tr";

const STEPS = [
  tr("처리 방식"),
  tr("모델 다운로드"),
  tr("마이크"),
  tr("참석자 목소리"),
] as const;

/**
 * SetupWizard — 처음 켰을 때 한 번 뜨는 초기 설정. 닫아도 쓸 수 있게 어느 단계도 막지 않는다: 고르지 않으면 서버의
 * 기본값을, 받지 않으면 첫 회의에서 받는다.
 *
 * `autoOpen`은 설치된 앱에서만 켠다 — 브라우저로 보는 개발 화면에서는 설정의 단추로만 연다.
 */
export function SetupWizard({ autoOpen }: { autoOpen: boolean }) {
  const [open, setOpen] = React.useState(() => autoOpen && !isSetupDone());
  const [step, setStep] = React.useState(0);

  React.useEffect(
    () =>
      onOpenSetup(() => {
        setStep(0);
        setOpen(true);
      }),
    [],
  );

  const finish = () => {
    markSetupDone();
    setOpen(false);
  };
  const next = () => (step === STEPS.length - 1 ? finish() : setStep(step + 1));

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : finish())}>
      <DialogContent
        className="max-w-[560px]"
        // 바깥을 잘못 눌러 첫 안내가 사라지지 않게 한다. 닫기(X)와 Esc는 그대로다.
        onInteractOutside={(e) => e.preventDefault()}
        // 기본값은 첫 단추에 초점을 줘, 권장이 아닌 첫 카드에 테두리가 둘려 고른 것처럼 보인다. 창 자체에 준다.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{tr("초기 설정")}</DialogTitle>
          <DialogDescription>
            {tr(
              "녹음, 전사, 요약은 모두 이 Mac 안에서 처리됩니다. 초기 설정은 처리 설정에서 언제든지 다시 진행할 수 있습니다.",
            )}
          </DialogDescription>
        </DialogHeader>
        <Steps current={step} />
        {open && step === 0 ? <PresetStep onNext={next} /> : null}
        {open && step === 1 ? (
          <ModelsStep onBack={() => setStep(0)} onNext={next} />
        ) : null}
        {open && step === 2 ? (
          <MicStep onBack={() => setStep(1)} onNext={next} />
        ) : null}
        {open && step === 3 ? (
          <VoiceStep onBack={() => setStep(2)} onNext={next} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function Steps({ current }: { current: number }) {
  return (
    <ol aria-label={tr("초기 설정 단계")} className="flex items-center gap-1.5">
      {STEPS.map((label, i) => (
        <li
          key={label}
          aria-current={i === current ? "step" : undefined}
          className={cn(
            "flex min-w-0 flex-1 flex-col gap-1.5 border-t-2 pt-1.5 text-xs",
            i <= current
              ? "border-[color:var(--accent-solid)]"
              : "border-[color:var(--border-subtle)]",
            i === current
              ? "font-semibold text-foreground"
              : "text-[color:var(--text-muted)]",
          )}
        >
          <span className="truncate">
            {i + 1}. {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function StepFooter({
  onBack,
  onNext,
  nextLabel = tr("다음"),
  busy = false,
}: {
  onBack?: () => void;
  onNext: () => void;
  nextLabel?: string;
  busy?: boolean;
}) {
  return (
    <DialogFooter>
      {onBack ? (
        <Button type="button" variant="secondary" onClick={onBack}>
          {tr("이전")}
        </Button>
      ) : null}
      <Button type="button" loading={busy} disabled={busy} onClick={onNext}>
        {nextLabel}
      </Button>
    </DialogFooter>
  );
}

function PresetStep({ onNext }: { onNext: () => void }) {
  const { data: caps } = useCapabilities();
  const { data: settings } = useProcessingSettings();
  const { data: models } = useModels();
  const update = useUpdateProcessingSettings();
  const [picked, setPicked] = React.useState<PresetName | null>(null);
  const recommended = caps?.recommended_preset;
  // 권장을 미리 골라 둔다. 이미 직접 바꿔 둔 사람(다시 하기)에게는 지금 값을 보인다.
  const choice =
    picked ??
    (isSetupDone() && settings && settings.preset !== "custom"
      ? settings.preset
      : (recommended ?? null));

  const save = () => {
    if (!choice || !settings || choice === settings.preset) return onNext();
    update.mutate(
      {
        preset: choice,
        language: isSttLanguage(settings.language) ? settings.language : "ko",
        summary_language: settings.summary_language,
      },
      {
        onSuccess: onNext,
        onError: (error) =>
          toast({
            variant: "error",
            title: tr("저장에 실패했습니다."),
            description: isApiError(error) ? error.message : undefined,
          }),
      },
    );
  };

  return (
    <>
      <p className="text-sm text-[color:var(--text-secondary)]">
        {caps
          ? tr(
              "이 Mac은 {0}, 메모리 {1} GB입니다. 권장 설정을 그대로 사용할 수 있습니다.",
              caps.chip ?? caps.arch,
              caps.memory_gb,
            )
          : tr("이 Mac의 사양을 확인하는 중…")}
      </p>
      <div
        role="radiogroup"
        aria-label={tr("처리 방식")}
        className="flex flex-col gap-2"
      >
        {PRESET_ORDER.map((name) => {
          const meta = PRESET_META[name];
          const tooOld =
            meta.summary_model === TURBO_SUMMARY_MODEL &&
            caps?.turbo_eligible === false;
          const need = models ? presetDownloadNeed(models, meta) : null;
          const checked = choice === name;
          return (
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={checked}
              disabled={tooOld}
              onClick={() => setPicked(name)}
              className={cn(
                "flex items-center justify-between gap-3 rounded-md border px-3.5 py-3 text-left outline-none transition-colors duration-[80ms] focus-visible:[box-shadow:var(--focus-ring)]",
                tooOld ? "cursor-not-allowed opacity-50" : "cursor-pointer",
                checked
                  ? "border-[color:var(--accent-6)] bg-[var(--accent-1)]"
                  : "border-border hover:bg-[var(--surface-hover)]",
              )}
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  {meta.label}
                  {recommended === name ? (
                    <Badge variant="accent">{tr("권장")}</Badge>
                  ) : null}
                </span>
                <span className="text-xs text-[color:var(--text-muted)]">
                  {tooOld ? tr("macOS 26부터 사용할 수 있습니다") : meta.desc}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end text-xs text-[color:var(--text-secondary)]">
                <span>{modelWithRole("summary", meta.summary_model)}</span>
                {need && need.bytes > 0 ? (
                  <span
                    className={
                      need.exceedsFree ? "text-[color:var(--red-text)]" : ""
                    }
                  >
                    {trx("받을 용량 약 {0}", formatBytes(need.bytes))}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
      <StepFooter onNext={save} busy={update.isPending} />
    </>
  );
}

function ModelsStep({
  onBack,
  onNext,
}: {
  onBack: () => void;
  onNext: () => void;
}) {
  const { data, isError } = useModels();
  const download = useDownloadModel();
  const [starting, setStarting] = React.useState(false);
  const ready = data !== undefined && data.scannedAt !== null;
  const rows = ready ? neededModels(data) : [];
  const plan = downloadPlan(rows);
  const current = currentSttBackend(rows);
  const short =
    ready &&
    data.freeBytes !== null &&
    plan.remainingBytes !== null &&
    plan.remainingBytes > data.freeBytes;

  // 서버가 요청을 한 줄로 세우므로 차례로 보낸다. 하나가 거절돼도 나머지는 이어서 요청한다.
  const startAll = async () => {
    setStarting(true);
    let failed = false;
    for (const { role, name, backend } of plan.toStart) {
      try {
        await download.mutateAsync({ role, name, backend });
      } catch {
        failed = true;
      }
    }
    setStarting(false);
    if (failed)
      toast({
        variant: "error",
        title: tr("일부 모델을 다운로드하지 못했습니다."),
        description: tr("처리 설정 › 모델에서 다시 다운로드할 수 있습니다."),
      });
  };

  return (
    <>
      <p className="text-sm text-[color:var(--text-secondary)]">
        {tr(
          "한 번 다운로드하면 이후에는 인터넷 연결 없이 사용할 수 있습니다. 다음 단계로 이동해도 다운로드는 계속됩니다.",
        )}
      </p>
      {isError ? (
        <p role="alert" className="text-sm text-[color:var(--red-text)]">
          {tr(
            "모델 상태를 불러오지 못했습니다. 처리 설정 › 모델에서 다운로드할 수 있습니다.",
          )}
        </p>
      ) : !ready ? (
        <p role="status" className="text-sm text-[color:var(--text-muted)]">
          {tr(
            "모델 상태를 확인하고 있습니다. 처음 실행할 때는 1분 정도 걸립니다.",
          )}
        </p>
      ) : (
        <ul
          aria-label={tr("필요한 모델")}
          className="flex flex-col divide-y divide-[color:var(--border-subtle)] rounded-md border border-border px-3.5"
        >
          {rows.map((r) => (
            <ModelLine
              key={`${r.role}:${r.name}:${r.backend ?? ""}`}
              row={r}
              label={rowLabelWithRole(r, current)}
            />
          ))}
        </ul>
      )}
      {ready && !plan.complete ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            iconLeft={<Icon name="download" size={15} />}
            loading={starting}
            disabled={starting || short || plan.toStart.length === 0}
            onClick={() => void startAll()}
          >
            {plan.toStart.length === 0 && plan.running
              ? tr("다운로드 중")
              : plan.remainingBytes === null
                ? tr("모두 다운로드")
                : tr(
                    "모두 다운로드 · 약 {0}",
                    formatBytes(plan.remainingBytes),
                  )}
          </Button>
          {short && data.freeBytes !== null ? (
            <span className="text-sm text-[color:var(--red-text)]">
              {trx(
                "남은 용량이 {0}로 부족합니다.",
                formatBytes(data.freeBytes),
              )}
            </span>
          ) : null}
        </div>
      ) : null}
      <StepFooter onBack={onBack} onNext={onNext} />
    </>
  );
}

function ModelLine({ row, label }: { row: ModelRow; label: string }) {
  const error = jobErrorText(row);
  const { downloading } = row;
  const pct =
    downloading && downloading.bytesTotal > 0
      ? Math.floor((downloading.bytesDone / downloading.bytesTotal) * 100)
      : null;
  return (
    <li className="flex flex-col gap-1.5 py-2.5 text-sm">
      <span className="flex items-center justify-between gap-3">
        <span className="text-foreground">{label}</span>
        <span className="flex items-center gap-1.5 text-[color:var(--text-secondary)]">
          {row.installed === "yes" ? (
            <Icon
              name="check"
              size={14}
              strokeWidth={2.4}
              className="text-[color:var(--green-text)]"
            />
          ) : null}
          {statusText(row)}
        </span>
      </span>
      {pct !== null ? (
        <span
          role="progressbar"
          aria-label={tr("{0} 다운로드", label)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="block h-1 w-full overflow-hidden rounded-full bg-[var(--gray-4)]"
        >
          <span
            className="block h-full rounded-full bg-[var(--accent-solid)] transition-[width] duration-150"
            style={{ width: `${pct}%` }}
          />
        </span>
      ) : null}
      {error ? (
        <span className="text-xs text-[color:var(--red-text)]">
          {error.text}
        </span>
      ) : null}
    </li>
  );
}

function MicStep({
  onBack,
  onNext,
}: {
  onBack: () => void;
  onNext: () => void;
}) {
  const [checking, setChecking] = React.useState(false);
  const [result, setResult] = React.useState<CaptureDevices | null>(null);

  const check = async () => {
    setChecking(true);
    setResult(await requestCaptureDevices());
    setChecking(false);
  };

  return (
    <>
      <p className="text-sm text-[color:var(--text-secondary)]">
        {tr(
          "이 Mac으로 직접 녹음하려면 마이크 권한이 필요합니다. 녹음 파일만 업로드한다면 이 단계를 건너뛰어도 됩니다.",
        )}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="secondary"
          iconLeft={<Icon name="mic" size={15} />}
          loading={checking}
          disabled={checking}
          onClick={() => void check()}
        >
          {tr("마이크 확인하기")}
        </Button>
        {result?.ok ? (
          <span role="status" className="text-sm text-foreground">
            {trx(
              "사용할 수 있습니다 — {0}",
              result.devices[0]?.label || tr("마이크"),
            )}
          </span>
        ) : null}
        {result && !result.ok ? (
          <span role="alert" className="text-sm text-[color:var(--red-text)]">
            {result.reason === "no_device"
              ? tr("연결된 마이크를 찾지 못했습니다.")
              : tr(
                  "마이크를 열지 못했습니다. 시스템 설정 › 개인정보 보호 및 보안 › 마이크에서 LocalScribe를 켜 주세요.",
                )}
          </span>
        ) : null}
      </div>
      <p className="text-sm text-[color:var(--text-muted)]">
        {tr(
          "화상회의 상대방의 목소리까지 녹음하려면 새 회의에서 “시스템 오디오도 녹음”을 켜세요. 처음 켤 때 macOS가 권한을 한 번 더 요청합니다.",
        )}
      </p>
      <StepFooter onBack={onBack} onNext={onNext} />
    </>
  );
}

const VOICE_STEPS = [
  tr("첫 회의를 처리하면 목소리별로 화자가 구분됩니다."),
  tr("“화자 확인”에서 목소리를 듣고 이름을 등록합니다."),
  tr("다음 회의부터는 참석자만 선택하면 이름이 자동으로 표시됩니다."),
];

function VoiceStep({
  onBack,
  onNext,
}: {
  onBack: () => void;
  onNext: () => void;
}) {
  return (
    <>
      <ol className="flex flex-col gap-2.5">
        {VOICE_STEPS.map((text, i) => (
          <li key={text} className="flex items-start gap-2.5 text-sm">
            <span
              aria-hidden
              className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-bg)] text-xs font-semibold text-[color:var(--accent-text)]"
            >
              {i + 1}
            </span>
            <span className="text-foreground">{text}</span>
          </li>
        ))}
      </ol>
      <p className="rounded-md border border-border bg-[var(--gray-1)] px-3.5 py-3 text-sm text-[color:var(--text-secondary)]">
        {tr(
          "목소리 특징은 개인을 식별할 수 있는 정보입니다. 이 Mac에만 저장되지만, 녹음하고 이름을 등록하기 전에 참석자에게 알리고 동의를 받아야 합니다.",
        )}
      </p>
      <StepFooter onBack={onBack} onNext={onNext} nextLabel={tr("시작하기")} />
    </>
  );
}
