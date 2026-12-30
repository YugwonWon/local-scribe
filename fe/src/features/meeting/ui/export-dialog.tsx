import * as React from "react";

import { env } from "@/shared/config/env";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { SegmentedControl } from "@/shared/ui/segmented-control";
import { Switch } from "@/shared/ui/switch";
import { toast } from "@/shared/ui/use-toast";

import { useMeetingLenses } from "../api/lenses";
import { mapMeetingLenses } from "../api/mappers";
import { useMeetingNote } from "../api/notes";
import type { Meeting } from "../model/types";
import {
  toHtml,
  toMarkdown,
  toText,
  transcriptBlocks,
} from "../lib/export-document";
import { toDocx } from "../lib/export-docx";
import { htmlToPdf } from "../lib/export-pdf";
import { summaryBlocks, type SummarySource } from "../lib/export-summary";
import {
  buildTranscriptExport,
  exportFilename,
  transcriptHeader,
} from "../lib/export-transcript";
import { tr, trx } from "@/shared/i18n/tr";

export type ExportMeeting = SummarySource &
  Pick<Meeting, "id" | "date" | "utterances">;

type ExportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meeting: ExportMeeting;
};

type ExportContent = "minutes" | "transcript";

const CONTENTS: { value: ExportContent; label: string }[] = [
  { value: "minutes", label: tr("회의록##문서") },
  { value: "transcript", label: tr("전사") },
];

type FileFormat = "pdf" | "docx" | "md" | "txt" | "srt";

const FORMAT_LABEL: Record<FileFormat, string> = {
  pdf: "PDF",
  docx: "Word",
  md: "MD",
  txt: "TXT",
  srt: "SRT",
};

/** PDF는 데스크톱 앱만 만들 수 있다. SRT는 자막이라 전사에만 있다. */
function formatsOf(content: ExportContent): FileFormat[] {
  const formats: FileFormat[] = ["docx", "md", "txt"];
  if (env.desktopApi) formats.unshift("pdf");
  if (content === "transcript") formats.push("srt");
  return formats;
}

const TEXT_MIME = {
  txt: "text/plain;charset=utf-8",
  srt: "application/x-subrip;charset=utf-8",
  md: "text/markdown;charset=utf-8",
};

function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function ExportDialog({
  open,
  onOpenChange,
  meeting,
}: ExportDialogProps) {
  const [pickedContent, setContent] = React.useState<ExportContent>();
  const [pickedFormat, setFormat] = React.useState<FileFormat>();
  const [timestamps, setTimestamps] = React.useState(true);
  const [speakers, setSpeakers] = React.useState(true);
  const [withLenses, setWithLenses] = React.useState(true);
  // 메모는 혼자 보려고 적은 것일 수 있어 켤 때만 넣는다.
  const [withNote, setWithNote] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const summarized = meeting.segments.length > 0 || meeting.topics.length > 0;
  const content = pickedContent ?? (summarized ? "minutes" : "transcript");
  const minutes = content === "minutes";
  const formats = formatsOf(content);
  const format =
    pickedFormat && formats.includes(pickedFormat) ? pickedFormat : formats[0];

  const lenses = useMeetingLenses(
    open && minutes && withLenses ? meeting.id : undefined,
  );
  const note = useMeetingNote(
    open && minutes && withNote ? meeting.id : undefined,
  );
  const failed = [
    withLenses && lenses.isError && tr("할 일·결정·약속"),
    withNote && note.isError && tr("메모"),
  ].filter(Boolean);
  const ready = minutes
    ? (!withLenses || lenses.isSuccess) && (!withNote || note.isSuccess)
    : meeting.utterances.length > 0;

  const blocks = () =>
    minutes
      ? summaryBlocks(meeting, {
          lenses: withLenses
            ? mapMeetingLenses(lenses.data?.items ?? [], meeting.speakers)
            : {},
          note: withNote ? (note.data?.body_md ?? "") : "",
        })
      : transcriptBlocks(meeting, { timestamps, speakers });

  const buildText = (as: "md" | "txt" | "srt"): string => {
    if (as === "md") return toMarkdown(blocks());
    if (minutes) return toText(blocks());
    const body = buildTranscriptExport(meeting, as, { timestamps, speakers });
    return as === "txt" ? transcriptHeader(meeting) + body : body;
  };

  const buildFile = async (): Promise<Blob> => {
    if (format === "pdf") return htmlToPdf(toHtml(blocks()));
    if (format === "docx") return toDocx(blocks());
    return new Blob([buildText(format)], { type: TEXT_MIME[format] });
  };

  const handleExport = async () => {
    setBusy(true);
    try {
      saveFile(
        await buildFile(),
        exportFilename(meeting, format, minutes ? tr("_회의록") : ""),
      );
      onOpenChange(false);
    } catch {
      toast({
        variant: "error",
        title: tr("파일을 만들지 못했습니다."),
        description: tr("다른 형식으로 다시 시도해 주세요."),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    try {
      if (format === "pdf" || format === "docx") {
        // 메일이나 문서에 붙이면 제목과 표가 살아 있게 서식도 함께 넣는다.
        const part = (type: string, text: string) => new Blob([text], { type });
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": part("text/html", toHtml(blocks())),
            "text/plain": part("text/plain", buildText("txt")),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(buildText(format));
      }
    } catch {
      toast({ variant: "error", title: tr("복사하지 못했습니다.") });
      return;
    }
    toast({ variant: "success", title: tr("클립보드에 복사했습니다.") });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("회의 내용 내보내기")}</DialogTitle>
          <DialogDescription>
            {trx("“{0}” 회의를 파일로 저장하거나 복사합니다.", meeting.title)}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <SegmentedControl
            options={CONTENTS}
            value={content}
            onChange={setContent}
            aria-label={tr("내보낼 내용")}
          />
          <SegmentedControl
            options={formats.map((value) => ({
              value,
              label: FORMAT_LABEL[value],
            }))}
            value={format}
            onChange={setFormat}
            aria-label={tr("파일 형식")}
          />

          {minutes ? (
            <div className="flex flex-col gap-3">
              <Switch
                label={tr("할 일·결정·약속 포함")}
                checked={withLenses}
                onChange={(e) => setWithLenses(e.currentTarget.checked)}
              />
              <Switch
                label={tr("메모 포함")}
                checked={withNote}
                onChange={(e) => setWithNote(e.currentTarget.checked)}
              />
              <p className="text-xs text-[color:var(--text-muted)]">
                {tr(
                  "AI가 작성한 내용이므로 오류가 있을 수 있습니다. 보내기 전에 원문과 대조해 주세요.",
                )}
              </p>
              {failed.length ? (
                <p
                  role="alert"
                  className="text-xs text-[color:var(--red-text)]"
                >
                  {trx(
                    "{0} 내용을 불러오지 못했습니다. 선택을 해제하거나 잠시 후 다시 시도해 주세요.",
                    failed.join(", "),
                  )}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {/* 자막 규격이 시각을 요구하므로 SRT에서는 끌 수 있는 것처럼 보이지 않는다. */}
              {format !== "srt" && (
                <Switch
                  label={tr("시간 기록 포함")}
                  checked={timestamps}
                  onChange={(e) => setTimestamps(e.currentTarget.checked)}
                />
              )}
              <Switch
                label={tr("화자 이름 포함")}
                checked={speakers}
                onChange={(e) => setSpeakers(e.currentTarget.checked)}
              />
            </div>
          )}
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="secondary">
              {tr("취소")}
            </Button>
          </DialogClose>
          <Button
            type="button"
            variant="secondary"
            disabled={!ready || busy}
            onClick={() => void handleCopy()}
          >
            {tr("복사")}
          </Button>
          <Button
            type="button"
            disabled={!ready || busy}
            onClick={() => void handleExport()}
          >
            {busy ? tr("만드는 중") : tr("내보내기")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
