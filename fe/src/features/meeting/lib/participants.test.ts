import { expect, test } from "vitest";

import {
  boundsFromParticipants,
  mergeBounds,
  missingParticipants,
  reprocessParticipants,
} from "./participants";

test("고른 사람만 참석했을 때만, 두 명부터 최대를 채운다", () => {
  expect(boundsFromParticipants(3, true)).toEqual({ max: 3 });
  expect(boundsFromParticipants(3, false)).toBeUndefined();
  expect(boundsFromParticipants(1, true)).toBeUndefined();
  expect(boundsFromParticipants(0, true)).toBeUndefined();
});

test("직접 적은 값이 자동 값을 이긴다", () => {
  expect(mergeBounds(undefined, undefined)).toBeUndefined();
  expect(mergeBounds({ max: 3 }, undefined)).toEqual({ max: 3 });
  expect(mergeBounds({ max: 3 }, { min: 2 })).toEqual({ min: 2, max: 3 });
  expect(mergeBounds({ max: 3 }, { max: 5 })).toEqual({ max: 5 });
});

test("재처리는 처음에 고른 사람과 처리한 뒤 이름을 붙인 사람을 미리 고른다", () => {
  const clusters = [
    { resolvedSpeakerId: "spk_1", speakerStatus: "ready" as const },
    { resolvedSpeakerId: "spk_7", speakerStatus: "ready" as const },
    { resolvedSpeakerId: "spk_8", speakerStatus: "provisional" as const },
    { resolvedSpeakerId: null, speakerStatus: null },
  ];
  const expectedParticipants = [
    { id: "spk_2", name: "박", found: false },
    { id: "spk_1", name: "김", found: true },
  ];
  expect(reprocessParticipants({ expectedParticipants, clusters })).toEqual([
    "spk_2",
    "spk_1",
    "spk_7",
  ]);
  // 처음에 고르지 않은 회의는 예전처럼 등록된 화자 전체에서 찾는다.
  expect(reprocessParticipants({ expectedParticipants: [], clusters })).toEqual(
    [],
  );
});

test("못 찾은 참석자는 고른 순서대로 나온다", () => {
  const p = (id: string, found: boolean) => ({ id, name: id, found });
  expect(
    missingParticipants({
      expectedParticipants: [
        p("spk_3", false),
        p("spk_1", true),
        p("spk_2", false),
      ],
    }).map((x) => x.id),
  ).toEqual(["spk_3", "spk_2"]);
});
