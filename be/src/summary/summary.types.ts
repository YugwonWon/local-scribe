export type SummaryStatus = 'queued' | 'running' | 'done' | 'failed';

export interface SummarySegment {
  start_utterance_id: string;
  end_utterance_id: string;
  start_ms: number;
  end_ms: number;
  title: string;
  bullets: string[];
}

/** 발언자 한 사람의 의견. `diar_label`은 이 녹음 속 목소리라, 나중에 이름을 바꿔도 그 사람을 따라간다. */
export interface SummarySpeakerPoints {
  diar_label: string;
  points: string[];
}

export interface SummaryRow {
  meeting_id: string;
  processing_version: number;
  status: SummaryStatus;
  model: string;
  topics: string[];
  segments: SummarySegment[];
  /** 회의 전체를 한 단락으로 적은 글. 이 항목이 생기기 전에 만든 요약은 빈 문자열이다. */
  overview: string;
  speaker_points: SummarySpeakerPoints[];
  open_issues: string[];
  error: unknown;
}
