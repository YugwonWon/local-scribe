import { expect, test } from "vitest";
import { initials } from "@/shared/lib/initials";

test("아직 이름이 없는 화자는 번호만 보여 준다", () => {
  expect(initials("화자_003")).toBe("3");
  expect(initials("화자 12")).toBe("12");
  expect(initials("Speaker_010")).toBe("10");
});

test("작은 동그라미에는 한 글자만 넣는다", () => {
  expect(initials("박서연")).toBe("서연");
  expect(initials("박서연", 1)).toBe("서");
  expect(initials("Ada Lovelace")).toBe("AL");
  expect(initials("Ada Lovelace", 1)).toBe("A");
});
