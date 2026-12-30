import type { Device } from '../contracts/job-payload.schema';
import { TURBO_SUMMARY_MODEL, WHISPER_MODELS } from '@localscribe/contracts';
import type { SummaryLanguage, SummaryModel } from '@localscribe/contracts';

export const PRESET_REVISION = '2026-12-29.1';
export type PresetName = 'light' | 'standard' | 'quality';
export type WhisperModel = (typeof WHISPER_MODELS)[number];

export interface ProcessingConfig {
  preset: PresetName | 'custom';
  preset_revision: string | null;
  language: string;
  whisper_model: WhisperModel;
  devices: { diarization: Device; stt: Device };
  summary_model: SummaryModel;
  // 프리셋과 무관 — language처럼 이름 프리셋과 custom 양쪽에 있다.
  summary_language: SummaryLanguage;
}

const PRESETS: Record<
  PresetName,
  Pick<ProcessingConfig, 'whisper_model' | 'devices' | 'summary_model'>
> = {
  light: {
    whisper_model: 'cohere-transcribe-2',
    devices: { diarization: 'gpu', stt: 'gpu' },
    summary_model: 'mlx-community/Qwen3.5-4B-8bit',
  },
  standard: {
    whisper_model: 'cohere-transcribe-2',
    devices: { diarization: 'gpu', stt: 'gpu' },
    summary_model: TURBO_SUMMARY_MODEL,
  },
  quality: {
    whisper_model: 'cohere-transcribe-2',
    devices: { diarization: 'gpu', stt: 'gpu' },
    summary_model: 'mlx-community/Qwen3.5-27B-8bit',
  },
};

export function resolvePreset(
  name: PresetName, language: string, summaryLanguage: SummaryLanguage,
): ProcessingConfig {
  return {
    preset: name,
    preset_revision: PRESET_REVISION,
    language,
    whisper_model: PRESETS[name].whisper_model,
    devices: { ...PRESETS[name].devices },
    summary_model: PRESETS[name].summary_model,
    summary_language: summaryLanguage,
  };
}
