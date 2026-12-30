import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  noteBlocks,
  toHtml,
  toMarkdown,
  toText,
  transcriptBlocks,
  type DocBlock,
} from "./export-document";
import { toDocx } from "./export-docx";

const MINUTES: DocBlock[] = [
  { type: "title", text: "주간 <회의> & 점검" },
  {
    type: "info",
    when: "2026-08-27 (목) 10:00 – 10:30",
    people: ["박서연", "홍길동"],
  },
  { type: "heading", text: "요약" },
  { type: "subheading", text: "00:12 일정 확인" },
  { type: "list", items: [{ text: "5월에 출시한다." }] },
  { type: "heading", text: "할 일" },
  {
    type: "tasks",
    label: "할 일",
    items: [
      { text: "초안 공유", done: false, who: "홍길동", due: "2026-09-01" },
      { text: "회의실 예약", done: true },
    ],
  },
  { type: "heading", text: "메모" },
  { type: "note", markdown: "## 예산\n- [x] **확인**\n다음 주에 다시 본다" },
];

const TRANSCRIPT = transcriptBlocks(
  {
    title: "주간 회의",
    timeRange: "2026-08-27 (목) 10:00 – 10:30",
    attendees: [1],
    speakers: { 1: { id: "spk_1", name: "박서연", role: "", spk: 1, tint: 1 } },
    utterances: [
      { id: "u1", spk: 1, t: "00:12", text: "안녕하세요", status: "ok" },
      { id: "u2", spk: 9, t: "00:20", text: "누구세요", status: "ok" },
      { id: "u3", spk: 1, t: "00:30", text: "  ", status: "ok" },
    ].map((u) => ({ ...u, status: "ok" as const, sources: [] })),
  },
  { timestamps: true, speakers: true },
);

describe("toText", () => {
  it("기호 없는 글로 읽히게 쓴다", () => {
    expect(toText(MINUTES)).toBe(`주간 <회의> & 점검

2026-08-27 (목) 10:00 – 10:30
참석자: 박서연, 홍길동

■ 요약

00:12 일정 확인

- 5월에 출시한다.

■ 할 일

☐ 초안 공유 (담당: 홍길동, 기한: 2026-09-01)
☑ 회의실 예약

■ 메모

예산

☑ 확인

다음 주에 다시 본다
`);
  });
});

describe("toMarkdown", () => {
  it("전사는 말한 사람과 시각을 앞에 둔다. 빈 발화는 빼고, 모르는 화자는 번호로 적는다", () => {
    expect(toMarkdown(TRANSCRIPT)).toBe(`# 주간 회의

2026-08-27 (목) 10:00 – 10:30
참석자: 박서연

**박서연** 00:12
안녕하세요

**화자 9** 00:20
누구세요
`);
  });
});

describe("toHtml", () => {
  const page = () =>
    new DOMParser().parseFromString(toHtml(MINUTES), "text/html");

  it("회의에서 나온 글자를 태그로 읽지 않는다", () => {
    expect(page().querySelector("h1")?.textContent).toBe("주간 <회의> & 점검");
    expect(page().title).toBe("주간 <회의> & 점검");
    const evil = toHtml([
      { type: "text", text: '<img src=x onerror="alert(1)">' },
    ]);
    expect(evil).not.toContain("<img");
  });

  it("할 일은 담당과 기한이 있는 표가 된다", () => {
    const rows = [...page().querySelectorAll(".tasks tr")].map((tr) =>
      [...tr.children].map((c) => c.textContent),
    );
    expect(rows).toEqual([
      ["", "할 일", "담당", "기한"],
      ["☐", "초안 공유", "홍길동", "2026-09-01"],
      ["☑", "회의실 예약", "", ""],
    ]);
  });
});

describe("noteBlocks", () => {
  it("제목·목록·체크박스를 살리고 나머지 기호는 뗀다", () => {
    expect(
      noteBlocks(
        "# 제목\n\n- 하나\n* `둘`\n- [ ] *셋*\n\n본문 [링크](https://a.kr/x_y_z) snake_case_name 2 * 3 * 4",
      ),
    ).toEqual([
      { type: "subheading", text: "제목" },
      {
        type: "list",
        items: [
          { text: "하나", done: undefined },
          { text: "둘", done: undefined },
          { text: "셋", done: false },
        ],
      },
      {
        type: "text",
        text: "본문 링크 (https://a.kr/x_y_z) snake_case_name 2 * 3 * 4",
      },
    ]);
  });
});

describe("toDocx", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "om-docx-"));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const documentXml = async (blocks: DocBlock[]) => {
    const file = path.join(dir, "out.docx");
    const blob = await toDocx(blocks);
    writeFileSync(file, Buffer.from(await blob.arrayBuffer()));
    return execFileSync("unzip", ["-p", file, "word/document.xml"], {
      encoding: "utf8",
    });
  };

  it("Word 제목 스타일과 목록, 표로 만든다", async () => {
    const xml = await documentXml(MINUTES);
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    expect(doc.querySelector("parsererror")).toBeNull();
    const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const styles = [...doc.getElementsByTagNameNS(W, "pStyle")].map((e) =>
      e.getAttributeNS(W, "val"),
    );
    expect(styles.filter((s) => s === "Title")).toHaveLength(1);
    expect(styles.filter((s) => s === "Heading1")).toHaveLength(3);
    expect(styles.filter((s) => s === "Heading2")).toHaveLength(2);
    expect(doc.getElementsByTagNameNS(W, "tbl")).toHaveLength(2);
    expect(doc.documentElement.textContent).toContain("주간 <회의> & 점검");
    expect(doc.documentElement.textContent).toContain("2026-09-01");
  });

  it("전사도 말한 사람과 시각을 담는다", async () => {
    const xml = await documentXml(TRANSCRIPT);
    expect(xml).toContain("박서연");
    expect(xml).toContain("00:20");
    expect(xml).toContain("누구세요");
  });
});
