import type { Meeting } from "../model/types";
import { languageStore } from "@/shared/i18n";
import { tr } from "@/shared/i18n/tr";

/**
 * 내보낼 문서의 내용. PDF·Word·Markdown·TXT에 같은 내용이 들어가도록 내용은 여기 블록으로 한 번만
 * 만들고, 형식마다 모양만 바꾼다. Word는 라이브러리가 커서 `export-docx.ts`에 따로 있다.
 *
 * 순수 함수만 둔다 — 파일 저장은 다이얼로그 몫이다.
 */
export type ListItem = { text: string; done?: boolean };
export type TaskItem = {
  text: string;
  done: boolean;
  who?: string;
  due?: string;
};

export type DocBlock =
  | { type: "title" | "heading" | "subheading" | "text"; text: string }
  | { type: "info"; when: string; people: string[] }
  | { type: "list"; items: ListItem[] }
  /** 담당과 기한이 있는 목록. PDF와 Word에서는 표가 된다. */
  | { type: "tasks"; label: string; items: TaskItem[] }
  /** 사용자가 쓴 Markdown 메모. */
  | { type: "note"; markdown: string }
  | { type: "speech"; name?: string; time?: string; text: string };

export function transcriptBlocks(
  meeting: Pick<
    Meeting,
    "title" | "timeRange" | "attendees" | "speakers" | "utterances"
  >,
  opts: { timestamps: boolean; speakers: boolean },
): DocBlock[] {
  const nameOf = (spk: number) =>
    meeting.speakers[spk]?.name ?? tr("화자 {0}", spk);
  return [
    { type: "title", text: meeting.title },
    {
      type: "info",
      when: meeting.timeRange,
      people: opts.speakers ? meeting.attendees.map(nameOf) : [],
    },
    ...meeting.utterances
      .filter((u) => u.text.trim() !== "")
      .map(
        (u): DocBlock => ({
          type: "speech",
          name: opts.speakers ? nameOf(u.spk) : undefined,
          time: opts.timestamps ? u.t : undefined,
          text: u.text.trim(),
        }),
      ),
  ];
}

/** 굵게·기울임·코드 기호는 떼고, 링크는 "글자 (주소)"로 쓴다. */
function plainInline(line: string): string {
  return line
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1 ($2)")
    .replace(/(\*\*|__|`|~~)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])([*_])(\S|\S.*?\S)\2(?=[\s).,!?]|$)/g, "$1$3")
    .trim();
}

/** 메모에서는 제목·목록·체크박스만 살린다. 메모 편집기가 넣어 주는 모양이 그 셋이다. */
export function noteBlocks(markdown: string): DocBlock[] {
  const out: DocBlock[] = [];
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    const item = /^[-*+]\s+(?:\[([ xX])\]\s+)?(.+)$/.exec(line);
    if (heading) {
      out.push({ type: "subheading", text: plainInline(heading[1]) });
    } else if (item) {
      const entry: ListItem = {
        text: plainInline(item[2]),
        done: item[1] === undefined ? undefined : item[1] !== " ",
      };
      const last = out[out.length - 1];
      if (last?.type === "list") last.items.push(entry);
      else out.push({ type: "list", items: [entry] });
    } else {
      out.push({ type: "text", text: plainInline(line) });
    }
  }
  return out;
}

export function taskText(task: TaskItem): string {
  const details = [
    task.who && tr("담당: {0}", task.who),
    task.due && tr("기한: {0}", task.due),
  ].filter(Boolean);
  return `${task.text}${details.length ? ` (${details.join(", ")})` : ""}`;
}

const infoText = (when: string, people: string[]) =>
  people.length ? tr("{0}\n참석자: {1}", when, people.join(", ")) : when;

export function toMarkdown(blocks: DocBlock[]): string {
  const parts = blocks.map((b) => {
    switch (b.type) {
      case "title":
        return `# ${b.text}`;
      case "heading":
        return `## ${b.text}`;
      case "subheading":
        return `### ${b.text}`;
      case "text":
        return b.text;
      case "info":
        return infoText(b.when, b.people);
      case "list":
        return b.items
          .map(({ text, done }) =>
            done === undefined
              ? `- ${text}`
              : `- [${done ? "x" : " "}] ${text}`,
          )
          .join("\n");
      case "tasks":
        return b.items
          .map((t) => `- [${t.done ? "x" : " "}] ${taskText(t)}`)
          .join("\n");
      case "note":
        return b.markdown.trim();
      case "speech": {
        const who = [b.name && `**${b.name}**`, b.time].filter(Boolean);
        return who.length ? `${who.join(" ")}\n${b.text}` : b.text;
      }
    }
  });
  return `${parts.join("\n\n")}\n`;
}

const BOX = { open: "☐", done: "☑" };
const box = (done: boolean) => (done ? BOX.done : BOX.open);

export function toText(blocks: DocBlock[]): string {
  const parts = blocks.map((b): string => {
    switch (b.type) {
      case "title":
      case "subheading":
      case "text":
        return b.text;
      case "heading":
        return `■ ${b.text}`;
      case "info":
        return infoText(b.when, b.people);
      case "list":
        return b.items
          .map(({ text, done }) =>
            done === undefined ? `- ${text}` : `${box(done)} ${text}`,
          )
          .join("\n");
      case "tasks":
        return b.items.map((t) => `${box(t.done)} ${taskText(t)}`).join("\n");
      case "note":
        return toText(noteBlocks(b.markdown)).trimEnd();
      case "speech": {
        const head = [b.time && `[${b.time}]`, b.name && `${b.name}:`];
        return [...head.filter(Boolean), b.text].join(" ");
      }
    }
  });
  return `${parts.join("\n\n")}\n`;
}

/** 두 네모의 크기가 같으려면 한 글꼴에서 나와야 한다. */
const boxHtml = (done: boolean) => `<span class="box">${box(done)}</span>`;

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ESCAPES[c]);

function blockHtml(b: DocBlock): string {
  switch (b.type) {
    case "title":
      return `<h1>${esc(b.text)}</h1>`;
    case "heading":
      return `<h2>${esc(b.text)}</h2>`;
    case "subheading":
      return `<h3>${esc(b.text)}</h3>`;
    case "text":
      return `<p>${esc(b.text)}</p>`;
    case "info": {
      const rows = [[tr("일시"), b.when]];
      if (b.people.length) rows.push([tr("참석자"), b.people.join(", ")]);
      const body = rows
        .map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`)
        .join("");
      return `<table class="info"><tbody>${body}</tbody></table>`;
    }
    case "list": {
      const items = b.items.map(({ text, done }) =>
        done === undefined
          ? `<li>${esc(text)}</li>`
          : `<li class="check">${boxHtml(done)} ${esc(text)}</li>`,
      );
      return `<ul>${items.join("")}</ul>`;
    }
    case "tasks": {
      const rows = b.items
        .map(
          (t) =>
            `<tr><td class="mark">${boxHtml(t.done)}</td><td>${esc(t.text)}</td>` +
            `<td>${esc(t.who ?? "")}</td><td>${esc(t.due ?? "")}</td></tr>`,
        )
        .join("");
      return (
        `<table class="tasks"><thead><tr><th class="mark"></th><th>${esc(b.label)}</th>` +
        `<th class="who">${esc(tr("담당"))}</th><th class="due">${esc(tr("기한"))}</th></tr></thead><tbody>${rows}</tbody></table>`
      );
    }
    case "note":
      return noteBlocks(b.markdown).map(blockHtml).join("\n");
    case "speech": {
      const who = [
        b.name && `<b>${esc(b.name)}</b>`,
        b.time && `<span>${esc(b.time)}</span>`,
      ].filter(Boolean);
      const head = who.length ? `<p class="who">${who.join(" ")}</p>` : "";
      return `<div class="speech">${head}<p>${esc(b.text)}</p></div>`;
    }
  }
}

const CSS = `
body { margin: 0; color: #1f2328; font: 10.5pt/1.65 "Apple SD Gothic Neo", "Malgun Gothic", sans-serif; word-break: keep-all; overflow-wrap: anywhere; }
h1 { margin: 0 0 10pt; font-size: 18pt; line-height: 1.35; }
h2 { margin: 18pt 0 6pt; padding-bottom: 3pt; border-bottom: 1px solid #c9cdd3; font-size: 13pt; }
h3 { margin: 10pt 0 3pt; font-size: 11pt; }
h1, h2, h3, .who { break-after: avoid; }
p { margin: 0 0 4pt; }
ul { margin: 0 0 4pt; padding-left: 15pt; }
li { margin: 1pt 0; break-inside: avoid; }
li.check { list-style: none; margin-left: -12pt; }
.box { font-family: "Apple Symbols", "Segoe UI Symbol"; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 1px solid #c9cdd3; padding: 4pt 7pt; text-align: left; vertical-align: top; }
th { background: #f3f4f6; font-weight: 600; }
tr { break-inside: avoid; }
.info th { width: 54pt; }
.mark { width: 12pt; text-align: center; }
.who { width: 74pt; }
.due { width: 74pt; }
p.who { width: auto; margin: 9pt 0 0; }
p.who span { color: #6b7280; font-size: 9pt; }
`;

export const titleOf = (blocks: DocBlock[]): string =>
  blocks.flatMap((b) => (b.type === "title" ? [b.text] : []))[0] ?? "";

/** PDF로 찍을 문서이자, 서식 있는 복사에 쓰는 HTML. */
export function toHtml(blocks: DocBlock[]): string {
  return (
    `<!doctype html><html lang="${languageStore.getSnapshot()}"><head><meta charset="utf-8"><title>${esc(titleOf(blocks))}</title>` +
    `<style>${CSS}</style></head><body>${blocks.map(blockHtml).join("\n")}</body></html>`
  );
}
