import { LENS_META } from "@/features/lens/model/meta";

import type { LensEntry, LensKind, Meeting } from "../model/types";
import { taskText, type DocBlock } from "./export-document";
import { tr } from "@/shared/i18n/tr";

export type SummarySource = Pick<
  Meeting,
  | "title"
  | "timeRange"
  | "attendees"
  | "speakers"
  | "topics"
  | "segments"
  | "overview"
  | "speakerPoints"
  | "openIssues"
>;

export type SummaryExtras = {
  lenses: Partial<Record<LensKind, LensEntry[]>>;
  note: string;
};

/** 회의록은 정해진 것부터 읽는다. */
const LENS_ORDER: LensKind[] = ["decision", "action", "promise"];

const list = (texts: string[]): DocBlock => ({
  type: "list",
  items: texts.map((text) => ({ text })),
});

export function summaryBlocks(
  source: SummarySource,
  { lenses, note }: SummaryExtras,
): DocBlock[] {
  const blocks: DocBlock[] = [
    { type: "title", text: source.title },
    {
      type: "info",
      when: source.timeRange,
      people: source.attendees.map((spk) => source.speakers[spk].name),
    },
  ];
  if (source.overview)
    blocks.push(
      { type: "heading", text: tr("핵심 요약") },
      { type: "text", text: source.overview },
    );
  for (const kind of LENS_ORDER) {
    const entries = lenses[kind] ?? [];
    if (!entries.length) continue;
    const { label } = LENS_META[kind];
    const items = entries.map((e) => ({
      text: e.text,
      done: e.done,
      who: e.who == null ? undefined : source.speakers[e.who]?.name,
      due: e.due,
    }));
    blocks.push(
      { type: "heading", text: label },
      // 결정은 끝내는 일이 아니라서 체크박스를 붙이지 않는다.
      kind === "decision"
        ? { type: "list", items: items.map((i) => ({ text: taskText(i) })) }
        : { type: "tasks", label, items },
    );
  }
  if (source.speakerPoints.length) {
    blocks.push({ type: "heading", text: tr("발언자별 의견") });
    for (const { spk, points } of source.speakerPoints)
      blocks.push(
        { type: "subheading", text: source.speakers[spk].name },
        list(points),
      );
  }
  if (source.openIssues.length)
    blocks.push(
      { type: "heading", text: tr("남은 쟁점") },
      list(source.openIssues),
    );
  if (source.segments.length) {
    blocks.push({ type: "heading", text: tr("단락별 요약") });
    for (const s of source.segments) {
      blocks.push({ type: "subheading", text: `${s.t} ${s.title}` });
      if (s.bullets.length) blocks.push(list(s.bullets));
    }
  }
  if (source.topics.length)
    blocks.push(
      { type: "heading", text: tr("주요 주제") },
      list(source.topics),
    );
  if (note.trim())
    blocks.push(
      { type: "heading", text: tr("메모") },
      { type: "note", markdown: note },
    );
  return blocks;
}
