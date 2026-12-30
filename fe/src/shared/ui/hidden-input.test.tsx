// 화면에서 숨긴 입력칸(sr-only)은 absolute다. 라벨이 기준 상자가 아니면 스크롤 칸 안에 있어도 페이지 전체를
// 기준으로 놓여, 페이지가 늘어나고 누를 때 화면이 밀린다.
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Checkbox } from "@/shared/ui/checkbox";
import { SegmentedControl } from "@/shared/ui/segmented-control";
import { Switch } from "@/shared/ui/switch";

test("숨긴 입력칸은 자기 라벨 안에 머문다", () => {
  render(
    <>
      <Checkbox label="확인" />
      <Switch label="켜기" />
      <SegmentedControl
        aria-label="범위"
        value="a"
        onChange={() => {}}
        options={[
          { value: "a", label: "하나" },
          { value: "b", label: "둘" },
        ]}
      />
    </>,
  );
  const inputs = [
    screen.getByRole("checkbox"),
    screen.getByRole("switch"),
    ...screen.getAllByRole("radio"),
  ];
  expect(inputs).toHaveLength(4);
  for (const input of inputs)
    expect(input.closest("label")).toHaveClass("relative");
});
