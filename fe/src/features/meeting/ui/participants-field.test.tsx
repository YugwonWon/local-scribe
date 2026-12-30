import { useState } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";

import { apiClient } from "@/shared/api/client";

import type { WireSpeaker } from "../api/types";
import { makeWireSpeaker } from "../api/wire-fixtures";
import { ParticipantsField } from "./participants-field";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(speakers: Partial<WireSpeaker>[], initial: string[] = []) {
  vi.spyOn(apiClient, "get").mockResolvedValue({
    data: speakers.map((s) => makeWireSpeaker(s)),
  } as never);
  const onChange = vi.fn();
  function Host() {
    const [ids, setIds] = useState(initial);
    const [only, setOnly] = useState(false);
    return (
      <ParticipantsField
        value={ids}
        onChange={(next) => {
          onChange(next);
          setIds(next);
        }}
        onlyThem={only}
        onOnlyThemChange={setOnly}
      />
    );
  }
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <Host />
    </QueryClientProvider>,
  );
  return onChange;
}

const KIM = { id: "spk_1", name: "김민수" };
const PARK = { id: "spk_2", name: "박지은" };

test("이름을 붙인 화자만 고를 수 있고, 나를 맨 앞에 놓는다", async () => {
  const onChange = setup([
    PARK,
    KIM,
    { id: "spk_3", name: "하나", is_me: true },
    { id: "spk_4", name: "화자 4", enrollment_status: "provisional" },
    { id: "spk_5", name: "등록 중", enrollment_status: "pending" },
  ]);
  fireEvent.click(await screen.findByRole("button", { name: "참석자 선택" }));
  const list = await screen.findByRole("list", { name: "등록된 화자" });
  expect(
    within(list)
      .getAllByRole("checkbox")
      .map((c) => c.closest("label")?.textContent),
  ).toEqual(["하나 (나)", "김민수", "박지은"]);

  fireEvent.click(within(list).getByRole("checkbox", { name: "박지은" }));
  fireEvent.click(within(list).getByRole("checkbox", { name: "김민수" }));
  expect(onChange).toHaveBeenLastCalledWith(["spk_2", "spk_1"]);
  fireEvent.click(within(list).getByRole("checkbox", { name: "박지은" }));
  expect(onChange).toHaveBeenLastCalledWith(["spk_1"]);
});

test("고른 사람을 표에서 바로 뺄 수 있다", async () => {
  const onChange = setup([KIM, PARK], ["spk_1", "spk_2"]);
  fireEvent.click(await screen.findByRole("button", { name: "김민수 빼기" }));
  expect(onChange).toHaveBeenLastCalledWith(["spk_2"]);
});

test("두 명부터 '말고는 말한 사람이 없습니다'를 물어보고, 처음에는 꺼져 있다", async () => {
  setup([KIM, PARK], ["spk_1"]);
  fireEvent.click(await screen.findByRole("button", { name: "참석자 선택" }));
  expect(screen.queryByRole("switch")).toBeNull();
  fireEvent.click(await screen.findByRole("checkbox", { name: "박지은" }));
  const only = (await screen.findByRole("switch", {
    name: "선택한 2명 외에 발언한 사람이 없습니다",
    hidden: true,
  })) as HTMLInputElement;
  expect(only.checked).toBe(false);
});

test("이름을 붙인 화자가 없으면 고르는 단추 대신 방법을 알려 준다", async () => {
  setup([{ id: "spk_4", name: "화자 4", enrollment_status: "provisional" }]);
  expect(
    await screen.findByText(/화자의 이름을 등록하면 다음 회의부터/),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "참석자 선택" })).toBeNull();
});

test("사람이 많으면 이름으로 찾는다", async () => {
  setup(
    Array.from({ length: 9 }, (_, i) => ({
      id: `spk_${i + 1}`,
      name: `팀원${i + 1}`,
    })),
  );
  fireEvent.click(await screen.findByRole("button", { name: "참석자 선택" }));
  fireEvent.change(await screen.findByLabelText("참석자 이름 찾기"), {
    target: { value: "팀원7" },
  });
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("참석자 이름 찾기"), {
    target: { value: "없는 사람" },
  });
  expect(screen.getByText("일치하는 이름이 없습니다.")).toBeTruthy();
});
