import type { IParagraphOptions, IRunOptions, ITableCellOptions } from "docx";

import { noteBlocks, titleOf, type DocBlock } from "./export-document";
import { tr } from "@/shared/i18n/tr";

/** 길이 단위는 twip(1/20pt), 글자 크기는 반 포인트다. */
const PAGE = { width: 11906, height: 16838, margin: 1134 };
const BODY_WIDTH = PAGE.width - PAGE.margin * 2;
const FONT = {
  ascii: "Malgun Gothic",
  hAnsi: "Malgun Gothic",
  eastAsia: "Malgun Gothic",
  cs: "Malgun Gothic",
};
const LINE = { style: "single", size: 4, color: "C9CDD3" } as const;
const BORDERS = { top: LINE, bottom: LINE, left: LINE, right: LINE };

/**
 * Word 문서를 만든다. 제목은 Word의 제목 스타일을 쓰므로 받은 사람이 탐색 창과 목차를 그대로 쓸 수 있다.
 * 라이브러리는 이 형식을 고른 때에만 읽는다.
 */
export async function toDocx(blocks: DocBlock[]): Promise<Blob> {
  const d = await import("docx");

  const run = (text: string, more: IRunOptions = {}) =>
    new d.TextRun({ text, ...more });
  const paragraph = (text: string, more: IParagraphOptions = {}) =>
    new d.Paragraph({ children: [run(text)], ...more });

  const table = (
    widths: number[],
    rows: { text: string; head?: boolean }[][],
    headerRow: boolean,
  ) =>
    new d.Table({
      width: { size: BODY_WIDTH, type: d.WidthType.DXA },
      columnWidths: widths,
      rows: rows.map(
        (cells, r) =>
          new d.TableRow({
            cantSplit: true,
            tableHeader: headerRow && r === 0,
            children: cells.map(({ text, head }, c) => {
              const cell: ITableCellOptions = {
                width: { size: widths[c], type: d.WidthType.DXA },
                borders: BORDERS,
                margins: { top: 60, bottom: 60, left: 110, right: 110 },
                shading: head ? { fill: "F3F4F6" } : undefined,
                children: [
                  new d.Paragraph({
                    spacing: { after: 0 },
                    children: [run(text, { bold: head })],
                  }),
                ],
              };
              return new d.TableCell(cell);
            }),
          }),
      ),
    });

  const render = (
    b: DocBlock,
  ): InstanceType<typeof d.Paragraph | typeof d.Table>[] => {
    switch (b.type) {
      case "title":
        return [paragraph(b.text, { heading: d.HeadingLevel.TITLE })];
      case "heading":
        return [paragraph(b.text, { heading: d.HeadingLevel.HEADING_1 })];
      case "subheading":
        return [paragraph(b.text, { heading: d.HeadingLevel.HEADING_2 })];
      case "text":
        return [paragraph(b.text)];
      case "info": {
        const rows = [[{ text: tr("일시"), head: true }, { text: b.when }]];
        if (b.people.length)
          rows.push([
            { text: tr("참석자"), head: true },
            { text: b.people.join(", ") },
          ]);
        return [table([1300, BODY_WIDTH - 1300], rows, false)];
      }
      case "list":
        return b.items.map(({ text, done }) =>
          done === undefined
            ? paragraph(text, {
                numbering: { reference: "bullets", level: 0 },
                spacing: { after: 40 },
              })
            : paragraph(`${done ? "☑" : "☐"} ${text}`, {
                spacing: { after: 40 },
              }),
        );
      case "tasks":
        return [
          table(
            [480, BODY_WIDTH - 480 - 1700 - 1600, 1700, 1600],
            [
              ["", b.label, tr("담당"), tr("기한")].map((text) => ({
                text,
                head: true,
              })),
              ...b.items.map((t) =>
                [t.done ? "☑" : "☐", t.text, t.who ?? "", t.due ?? ""].map(
                  (text) => ({ text }),
                ),
              ),
            ],
            true,
          ),
        ];
      case "note":
        return noteBlocks(b.markdown).flatMap(render);
      case "speech": {
        const head = [
          ...(b.name ? [run(b.name, { bold: true })] : []),
          ...(b.time
            ? [
                run(`${b.name ? "  " : ""}${b.time}`, {
                  color: "6B7280",
                  size: 18,
                }),
              ]
            : []),
        ];
        return [
          ...(head.length
            ? [
                new d.Paragraph({
                  keepNext: true,
                  spacing: { before: 160, after: 0 },
                  children: head,
                }),
              ]
            : []),
          paragraph(b.text),
        ];
      }
    }
  };

  return d.Packer.toBlob(
    new d.Document({
      title: titleOf(blocks),
      creator: "LocalScribe",
      styles: {
        default: {
          document: {
            run: { font: FONT, size: 21 },
            paragraph: { spacing: { after: 80, line: 312 } },
          },
          title: {
            run: { font: FONT, size: 36, bold: true },
            paragraph: { spacing: { after: 200 } },
          },
          heading1: {
            run: { font: FONT, size: 26, bold: true, color: "1F2328" },
            paragraph: { spacing: { before: 360, after: 120 }, keepNext: true },
          },
          heading2: {
            run: { font: FONT, size: 22, bold: true, color: "1F2328" },
            paragraph: { spacing: { before: 200, after: 60 }, keepNext: true },
          },
        },
      },
      numbering: {
        config: [
          {
            reference: "bullets",
            levels: [
              {
                level: 0,
                format: d.LevelFormat.BULLET,
                text: "•",
                style: { paragraph: { indent: { left: 360, hanging: 240 } } },
              },
            ],
          },
        ],
      },
      sections: [
        {
          properties: {
            page: {
              size: { width: PAGE.width, height: PAGE.height },
              margin: {
                top: PAGE.margin,
                bottom: PAGE.margin,
                left: PAGE.margin,
                right: PAGE.margin,
              },
            },
          },
          children: blocks.flatMap(render),
        },
      ],
    }),
  );
}
