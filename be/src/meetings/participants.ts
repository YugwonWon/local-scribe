import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { formatZodIssues } from '../common/zod-issues';
import { SpeakerIdSchema, MAX_PARTICIPANTS } from '../contracts/job-payload.schema';
import type { Queryable } from '../jobs/jobs.types';

// 회의에 참석한 사람(등록된 화자 id). 고르면 워커가 그 안에서만 목소리를 찾는다. 화자 수 힌트(speaker-bounds.ts)와
// 같은 이유로 처리 설정 오버라이드와 분리한다 — 참석자는 회의의 속성이다.
const ParticipantsSchema = z
  .array(SpeakerIdSchema)
  .min(1, 'participants must not be empty')
  .max(MAX_PARTICIPANTS)
  .transform((ids) => [...new Set(ids)]);

export function parseParticipants(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  const r = ParticipantsSchema.safeParse(raw);
  if (!r.success) throw new BadRequestException(formatZodIssues(r.error));
  return r.data;
}

/** multipart 필드용 — JSON 문자열. 빈 문자열은 "고르지 않음"이다. */
export function parseParticipantsString(s: string | undefined): string[] | undefined {
  if (s === undefined || s === '') return undefined;
  let raw: unknown;
  try { raw = JSON.parse(s); } catch { throw new BadRequestException('participants must be a valid JSON string'); }
  return parseParticipants(raw);
}

/** 본문이 가리키는 화자라 없으면 404가 아니라 400이다 (folder-id.ts와 같다). */
export async function assertParticipantsExist(exec: Queryable, ids: string[] | undefined): Promise<void> {
  if (!ids) return;
  const { rows } = await exec.query<{ id: string }>(`SELECT id FROM speaker WHERE id = ANY($1)`, [ids]);
  const known = new Set(rows.map((r) => r.id));
  const missing = ids.filter((id) => !known.has(id));
  if (missing.length > 0) throw new BadRequestException(`speaker not found: ${missing.join(', ')}`);
}
