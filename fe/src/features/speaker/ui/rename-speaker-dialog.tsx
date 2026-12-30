import * as React from "react";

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
import {
  useRenameSpeaker,
  useSpeakers,
  type SpeakerItem,
} from "@/features/speaker/api/speakers";
import { findSameName } from "../lib/same-name";
import { toErrorMessage } from "./error";
import { tr } from "@/shared/i18n/tr";

type RenameSpeakerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  speaker: SpeakerItem;
};

/** 화자 이름 변경 다이얼로그. provisional 화자는 이름 변경 시 등록됨으로 승격된다. */
export function RenameSpeakerDialog({
  open,
  onOpenChange,
  speaker,
}: RenameSpeakerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* 폼 상태는 내부 컴포넌트에 두어 열릴 때마다 현재 이름으로 초기화된다. */}
        <RenameForm speaker={speaker} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({
  speaker,
  onDone,
}: {
  speaker: SpeakerItem;
  onDone: () => void;
}) {
  const [name, setName] = React.useState(speaker.name);
  const rename = useRenameSpeaker();
  const speakers = useSpeakers();
  const others = (speakers.data ?? []).filter((s) => s.id !== speaker.id);
  const duplicated = findSameName(others, name) !== undefined;

  const trimmed = name.trim();
  const canSubmit = trimmed.length > 0 && !rename.isPending;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    rename.mutate(
      { id: speaker.id, name: trimmed },
      {
        onSuccess: () => {
          toast({ title: tr("이름을 변경했습니다."), variant: "success" });
          onDone();
        },
        onError: (error) => {
          toast({
            title: tr("이름 변경 실패"),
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
        <DialogTitle>{tr("이름 변경")}</DialogTitle>
        <DialogDescription>
          {tr("이 화자가 참석한 모든 회의에 반영됩니다.")}
        </DialogDescription>
      </DialogHeader>

      <Input
        label={tr("이름")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        hint={
          duplicated ? (
            <span className="text-warning-text">
              {tr(
                "이미 등록된 이름입니다. 같은 사람이라면 이름을 변경하지 말고 해당 화자로 병합하세요.",
              )}
            </span>
          ) : speaker.status === "provisional" ? (
            tr("이름을 저장하면 이 화자가 등록됨으로 확정됩니다.")
          ) : undefined
        }
        autoFocus
      />

      <DialogFooter>
        <DialogClose asChild>
          <Button variant="ghost">{tr("취소")}</Button>
        </DialogClose>
        <Button type="submit" loading={rename.isPending} disabled={!canSubmit}>
          {duplicated ? tr("그래도 변경") : tr("변경")}
        </Button>
      </DialogFooter>
    </form>
  );
}
