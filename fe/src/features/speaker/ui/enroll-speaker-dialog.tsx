import * as React from "react";

import { acceptAudio } from "@/shared/lib/accept-audio";
import { formatBytes } from "@/shared/lib/format-bytes";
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
import { Input } from "@/shared/ui/input";
import { toast } from "@/shared/ui/use-toast";
import { useEnrollSpeaker, useSpeakers } from "@/features/speaker/api/speakers";
import { findSameName } from "../lib/same-name";
import { toErrorMessage } from "./error";
import { tr } from "@/shared/i18n/tr";

type EnrollSpeakerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function EnrollSpeakerDialog({
  open,
  onOpenChange,
}: EnrollSpeakerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* 폼 상태는 내부 컴포넌트에 두어 다이얼로그가 열릴 때마다 초기화된다. */}
        <EnrollForm onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function EnrollForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const fileId = React.useId();
  const fileInput = React.useRef<HTMLInputElement>(null);
  const enroll = useEnrollSpeaker();
  const speakers = useSpeakers();
  const duplicated = findSameName(speakers.data ?? [], name) !== undefined;

  const trimmed = name.trim();
  const canSubmit = trimmed.length > 0 && file !== null && !enroll.isPending;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || file === null) return;
    enroll.mutate(
      { file, name: trimmed },
      {
        onSuccess: () => {
          toast({
            title: tr("화자 등록을 시작했습니다."),
            description: tr(
              "목소리 분석이 끝나면 상태가 등록됨으로 변경됩니다.",
            ),
            variant: "success",
          });
          onDone();
        },
        onError: (error) => {
          toast({
            title: tr("화자 등록 실패"),
            description: toErrorMessage(error),
            variant: "error",
          });
        },
      },
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{tr("화자 등록")}</DialogTitle>
        <DialogDescription>
          {tr(
            "화자의 목소리 샘플을 등록하면 회의에서 자동으로 식별할 수 있습니다.",
          )}
        </DialogDescription>
      </DialogHeader>

      <Input
        label={tr("이름")}
        placeholder={tr("예: 김지훈")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        hint={
          duplicated ? (
            <span className="text-warning-text">
              {tr(
                "이미 등록된 이름입니다. 다른 사람이라면 구분할 수 있는 이름을 사용하는 것이 좋습니다.",
              )}
            </span>
          ) : undefined
        }
        autoFocus
      />

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor={fileId}
          className="text-sm font-medium text-[color:var(--text-secondary)]"
        >
          {tr("오디오 샘플")}
        </label>
        <div className="flex items-center gap-2.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => fileInput.current?.click()}
          >
            {tr("파일 선택")}
          </Button>
          <span className="min-w-0 flex-1 truncate text-sm text-[color:var(--text-muted)]">
            {file
              ? `${file.name} · ${formatBytes(file.size)}`
              : tr("선택된 파일이 없습니다")}
          </span>
        </div>
        {/* 브라우저 기본 버튼은 화면 언어가 아니라 시스템 언어로 나온다. */}
        <input
          ref={fileInput}
          id={fileId}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={(e) => {
            const audio = acceptAudio(e.target.files?.[0]);
            if (!audio) e.target.value = "";
            setFile(audio);
          }}
        />
        <span className="text-xs text-[color:var(--text-muted)]">
          {tr("화자의 목소리가 또렷하게 녹음된 파일일수록 정확도가 높습니다.")}
        </span>
      </div>

      <DialogFooter>
        <DialogClose asChild>
          <Button variant="ghost">{tr("취소")}</Button>
        </DialogClose>
        <Button type="submit" loading={enroll.isPending} disabled={!canSubmit}>
          {duplicated ? tr("그래도 등록") : tr("등록")}
        </Button>
      </DialogFooter>
    </form>
  );
}
