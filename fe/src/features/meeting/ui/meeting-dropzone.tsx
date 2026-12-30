import * as React from "react";

import { acceptAudio } from "@/shared/lib/accept-audio";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { IconChip } from "@/shared/ui/icon-chip";
import { Kbd } from "@/shared/ui/kbd";

import { Icon } from "./icons";
import { tr } from "@/shared/i18n/tr";

type MeetingDropzoneProps = {
  compact: boolean;
  onFile: (file: File) => void;
  onRecord: () => void;
};

/**
 * 파일을 바로 올리지 않는 것은 새 회의 모달에서 옵션을 고른 뒤 올리기 위해서다.
 */
export function MeetingDropzone({
  compact,
  onFile,
  onRecord,
}: MeetingDropzoneProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = React.useState(false);

  const accept = (file: File | undefined) => {
    const audio = acceptAudio(file);
    if (audio) onFile(audio);
  };

  const pickFile = React.useEffectEvent(() => inputRef.current?.click());
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "KeyU" || !e.altKey) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.isComposing) return;
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.isContentEditable || t.closest("input, textarea, select"))
      )
        return;
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      e.preventDefault();
      pickFile();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const hasFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer.types).includes("Files");

  return (
    <section
      aria-label={tr("녹음 파일 올리기")}
      data-dragging={dragging || undefined}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        accept(e.dataTransfer.files[0]);
      }}
      className={cn(
        "rounded-lg border border-dashed border-[color:var(--gray-6)] transition-[border-color,background-color] duration-[var(--dur-instant)] ease-[var(--ease-standard)]",
        dragging && "border-[color:var(--accent-solid)] bg-[var(--accent-bg)]",
        compact
          ? "flex items-center gap-3 px-5 py-4"
          : "flex flex-col items-center gap-3 px-6 py-12 text-center",
      )}
    >
      <IconChip
        size={compact ? "md" : "lg"}
        className={compact ? "size-10" : "mb-1"}
      >
        <Icon name="waveform" size={compact ? 19 : 26} />
      </IconChip>
      <div className={cn("min-w-0", compact && "flex-1")}>
        <p
          className={cn(
            "font-semibold text-foreground",
            compact ? "text-sm" : "text-h2",
          )}
        >
          {tr("회의 녹음 파일을 이곳에 끌어다 놓으세요")}
        </p>
        <p
          className={cn(
            "text-[color:var(--text-muted)]",
            compact ? "text-xs" : "mt-1 text-sm",
          )}
        >
          {tr(
            "m4a, mp3, wav 등 오디오 파일 · 파일을 놓으면 옵션을 선택한 뒤 업로드합니다",
          )}
        </p>
      </div>
      <div className={cn("flex items-center gap-2", !compact && "mt-2")}>
        <Button
          type="button"
          size={compact ? "sm" : "md"}
          iconLeft={<Icon name="plus" size={15} />}
          onClick={() => inputRef.current?.click()}
        >
          {tr("파일 선택하기")}
          <Kbd
            aria-label={tr("단축키 Option U")}
            className="ml-1 border-transparent bg-transparent text-[color:var(--text-on-accent)] opacity-70"
          >
            ⌥U
          </Kbd>
        </Button>
        <Button
          type="button"
          variant="secondary"
          size={compact ? "sm" : "md"}
          onClick={onRecord}
        >
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full bg-[var(--red-9)]"
          />
          {tr("실시간 녹음 시작")}
          <span className="ml-1 font-mono text-2xs tracking-[var(--tracking-mono)] text-[color:var(--text-faint)]">
            REC
          </span>
        </Button>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        data-testid="dropzone-file-input"
        onChange={(e) => {
          accept(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </section>
  );
}
