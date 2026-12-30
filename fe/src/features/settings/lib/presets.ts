import {
  STT_LANGUAGES,
  SUMMARY_MODELS,
  TURBO_SUMMARY_MODEL,
  WHISPER_MODELS,
} from "@localscribe/contracts";
import type {
  Device,
  PresetName,
  SttLanguage,
  SummaryModel,
  WhisperModel,
} from "../api/types";
import { tr } from "@/shared/i18n/tr";

/**
 * 프리셋 카드 표시용 메타. 카드 요약 표시 전용이며, 저장 시엔 프리셋 이름(과 전사·요약 언어)만
 * 보내고 서버가 resolve한다. 예전 `desc` 문구("64GB+")는 서버 추천 규칙과 달라 48GB Mac에
 * "고품질 · 권장"과 "64GB+ 램에 알맞아요"가 함께 떴다.
 */
export const PRESET_META: Record<
  PresetName,
  {
    label: string;
    desc: string;
    whisper_model: WhisperModel;
    devices: { diarization: Device; stt: Device };
    summary_model: SummaryModel;
  }
> = {
  light: {
    label: tr("가볍게"),
    desc: tr("macOS 15에서도 사용할 수 있습니다"),
    whisper_model: "cohere-transcribe-2",
    devices: { diarization: "gpu", stt: "gpu" },
    summary_model: "mlx-community/Qwen3.5-4B-8bit",
  },
  standard: {
    label: tr("표준"),
    desc: tr("큰 언어 모델을 적은 메모리로 실행합니다"),
    whisper_model: "cohere-transcribe-2",
    devices: { diarization: "gpu", stt: "gpu" },
    summary_model: TURBO_SUMMARY_MODEL,
  },
  quality: {
    label: tr("고품질"),
    desc: tr("메모리 48GB 이상에 적합합니다"),
    whisper_model: "cohere-transcribe-2",
    devices: { diarization: "gpu", stt: "gpu" },
    summary_model: "mlx-community/Qwen3.5-27B-8bit",
  },
};

export const PRESET_ORDER: PresetName[] = ["light", "standard", "quality"];

/**
 * PRESET_META가 반영한 BE 프리셋 정의 revision. GET 응답의 preset_revision과
 * 다르면 서버 프리셋이 갱신된 것 — 카드 요약이 실제와 다를 수 있음을 UI에
 * 알린다 (드리프트 감지).
 */
export const PRESET_META_REVISION = "2026-12-29.1";

/**
 * 라벨을 Record로 두는 이유 — 배열이던 시절에는 `@localscribe/contracts`에 모델이 늘어도 셀렉트에는
 * 안 나타난 채 조용했다.
 */
const WHISPER_MODEL_LABELS: Record<WhisperModel, string> = {
  tiny: tr("Whisper tiny — 가장 빠름, 정확도 낮음"),
  base: "Whisper base",
  small: "Whisper small",
  medium: "Whisper medium",
  "large-v3": tr("Whisper large-v3 — Whisper 중 가장 정확, 느림"),
  "large-v3-turbo": tr("Whisper large-v3-turbo — 속도와 정확도의 균형"),
  "cohere-transcribe-2": tr("Cohere Transcribe 2 — 한국어에서 검증, GPU 전용"),
};

export const WHISPER_MODEL_OPTIONS: { value: WhisperModel; label: string }[] =
  WHISPER_MODELS.map((value) => ({
    value,
    label: WHISPER_MODEL_LABELS[value],
  }));

const SUMMARY_MODEL_LABELS: Record<SummaryModel, string> = {
  [TURBO_SUMMARY_MODEL]: tr("Gemma 4 26B — 적은 메모리, macOS 26부터"),
  "mlx-community/Qwen3.5-4B-8bit": tr("Qwen3.5 4B — 가장 빠름, 메모리 8GB"),
  "mlx-community/Qwen3.5-9B-8bit": tr("Qwen3.5 9B — 균형, 메모리 16GB 이상"),
  "mlx-community/Qwen3.5-27B-8bit": tr(
    "Qwen3.5 27B — 가장 정확, 메모리 48GB 이상",
  ),
};

export const SUMMARY_MODEL_OPTIONS: { value: SummaryModel; label: string }[] =
  SUMMARY_MODELS.map((value) => ({
    value,
    label: SUMMARY_MODEL_LABELS[value],
  }));

/** 라벨 Record를 베끼지 않으려고 셀렉트 라벨에서 파생한다. 렌즈 env 값처럼 카탈로그 밖 이름도 온다. */
export function modelShortLabel(role: string, name: string): string {
  const label =
    role === "stt"
      ? WHISPER_MODEL_LABELS[name as WhisperModel]
      : role === "summary"
        ? SUMMARY_MODEL_LABELS[name as SummaryModel]
        : undefined;
  if (label) return label.split(" — ")[0];
  return name.split("/").pop() ?? name;
}

/** 역할을 먼저 적고 모델 이름은 괄호에 넣는다 — "음성 모델 (Cohere Transcribe 2)". */
export function withModelRole(role: "stt" | "summary", label: string): string {
  return role === "stt"
    ? tr("음성 모델 ({0})", label)
    : tr("언어 모델 ({0})", label);
}

export function modelWithRole(role: "stt" | "summary", name: string): string {
  return withModelRole(role, modelShortLabel(role, name));
}

const STT_LANGUAGE_LABELS: Record<SttLanguage, string> = {
  auto: tr("자동 감지"),
  ko: tr("한국어"),
  en: tr("영어"),
  ja: tr("일본어"),
  zh: tr("중국어"),
};

export const STT_LANGUAGE_OPTIONS: { value: string; label: string }[] =
  STT_LANGUAGES.map((value) => ({ value, label: STT_LANGUAGE_LABELS[value] }));

export function isSttLanguage(value: string): value is SttLanguage {
  return (STT_LANGUAGES as readonly string[]).includes(value);
}

/**
 * 서버는 읽기만 관대하고 쓰기는 카탈로그로 조인다(BE `processing-config.ts`). 카탈로그 밖
 * 저장값을 얹지 않으면 셀렉트가 빈칸으로 보여 사용자가 무엇이 걸려 있는지 모른 채 다른 언어로
 * 덮어쓰게 된다.
 */
export function sttLanguageOptions(
  current: string,
): { value: string; label: string }[] {
  if (isSttLanguage(current)) return STT_LANGUAGE_OPTIONS;
  return [
    ...STT_LANGUAGE_OPTIONS,
    { value: current, label: tr("{0} — 목록에 없는 값", current) },
  ];
}

/**
 * 프리셋 카드의 장치 안내 — GPU가 아닌 단계만 적는다. 매 카드에
 * "화자 분리 GPU · 전사 GPU"를 되풀이하면 다른 점(가볍게의 CPU 전사)이 묻히고 카드만 줄바꿈된다.
 */
export function cpuStagesNote(devices: {
  diarization: Device;
  stt: Device;
}): string | null {
  const diarization = devices.diarization === "cpu";
  const stt = devices.stt === "cpu";
  if (diarization && stt) return tr("화자 분리와 전사는 CPU로 처리합니다");
  if (diarization) return tr("화자 분리는 CPU로 처리합니다");
  return stt ? tr("전사는 CPU로 처리합니다") : null;
}

export function deviceSummary(devices: {
  diarization: Device;
  stt: Device;
}): string {
  return tr(
    "화자 분리 {0} · 전사 {1}",
    devices.diarization.toUpperCase(),
    devices.stt.toUpperCase(),
  );
}
