import type { SpeakerBounds } from "../api/types";
import type { ClusterInfo, ExpectedParticipant } from "../model/types";

/**
 * 고른 사람만 참석했다면 그 인원이 화자 수의 최대다. 최소는 채우지 않는다 — 참석했어도 말하지 않은 사람이 있으면
 * 한 사람을 억지로 둘로 나눈다. 두 명부터 채운다: 한 명만 골랐을 때 최대를 1로 두면 나머지 목소리가 모두 그 사람
 * 것이 된다.
 */
export function boundsFromParticipants(
  count: number,
  onlyThem: boolean,
): SpeakerBounds | undefined {
  return onlyThem && count >= 2 ? { max: count } : undefined;
}

/** 자동으로 채운 값 위에 직접 적은 값을 얹는다. */
export function mergeBounds(
  auto: SpeakerBounds | undefined,
  typed: SpeakerBounds | undefined,
): SpeakerBounds | undefined {
  return auto || typed ? { ...auto, ...typed } : undefined;
}

/**
 * 재처리할 때 미리 골라 둘 참석자. 처음에 고른 사람에, 처리한 뒤 이름을 붙인 사람을 더한다 — 빼 두면 그 사람은
 * "고르지 않은 사람"이라 다시 이름 없는 화자가 된다. 처음에 고르지 않은 회의는 그대로 비워 둔다.
 */
export function reprocessParticipants(meeting: {
  expectedParticipants: ExpectedParticipant[];
  clusters: Pick<ClusterInfo, "resolvedSpeakerId" | "speakerStatus">[];
}): string[] {
  const expected = meeting.expectedParticipants.map((p) => p.id);
  if (expected.length === 0) return [];
  const named = meeting.clusters.flatMap((c) =>
    c.resolvedSpeakerId && c.speakerStatus === "ready"
      ? [c.resolvedSpeakerId]
      : [],
  );
  return [...new Set([...expected, ...named])];
}

/** 골랐지만 아직 목소리를 찾지 못한 참석자(고른 순서). 말을 하지 않았거나 목소리가 덜 닮은 사람이다. */
export function missingParticipants(meeting: {
  expectedParticipants: ExpectedParticipant[];
}): ExpectedParticipant[] {
  return meeting.expectedParticipants.filter((p) => !p.found);
}
