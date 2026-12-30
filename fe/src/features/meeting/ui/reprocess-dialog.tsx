import * as React from "react";

import { isApiError } from "@/shared/api/client";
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
import { toast } from "@/shared/ui/use-toast";
import { OverrideSection } from "@/features/settings/ui/override-section";
import { SttLanguageField } from "@/features/settings/ui/stt-language-field";
import type {
  ProcessingOverride,
  SttLanguage,
} from "@/features/settings/api/types";

import { useReprocessMeeting } from "../api/meetings";
import type { SpeakerBounds } from "../api/types";
import { boundsFromParticipants, mergeBounds } from "../lib/participants";
import { isSpeakerBoundsValid } from "../lib/speaker-bounds";
import { ParticipantsField } from "./participants-field";
import { SpeakerCountField } from "./speaker-count-field";
import { tr, trx } from "@/shared/i18n/tr";

type ReprocessDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meeting: { id: string; title: string | null };
  /** 열릴 때 미리 골라 둘 참석자(`reprocessParticipants`). */
  initialParticipants?: string[];
};

export function ReprocessDialog({
  open,
  onOpenChange,
  meeting,
  initialParticipants = [],
}: ReprocessDialogProps) {
  const [processing, setProcessing] = React.useState<
    ProcessingOverride | undefined
  >(undefined);
  const [sttLanguage, setSttLanguage] = React.useState<SttLanguage | undefined>(
    undefined,
  );
  const [typedBounds, setTypedBounds] = React.useState<
    SpeakerBounds | undefined
  >(undefined);
  const [participants, setParticipants] = React.useState<string[]>([]);
  const [onlyThem, setOnlyThem] = React.useState(false);
  // 처리 중에 바뀐 목록이 고르던 것을 덮지 않게, 열리는 순간에만 채운다.
  const [appliedOpen, setAppliedOpen] = React.useState(false);
  if (open !== appliedOpen) {
    setAppliedOpen(open);
    if (open) setParticipants(initialParticipants);
  }
  const autoBounds = boundsFromParticipants(participants.length, onlyThem);
  const speakers = mergeBounds(autoBounds, typedBounds);
  const reprocess = useReprocessMeeting();

  const resetForm = () => {
    setProcessing(undefined);
    setSttLanguage(undefined);
    setTypedBounds(undefined);
    setOnlyThem(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && reprocess.isPending) return;
    if (!next) resetForm();
    onOpenChange(next);
  };

  const handleConfirm = () => {
    if (reprocess.isPending || !isSpeakerBoundsValid(speakers)) return;
    reprocess.mutate(
      {
        id: meeting.id,
        processing: sttLanguage
          ? { ...processing, language: sttLanguage }
          : processing,
        speakers,
        participants,
      },
      {
        onSuccess: () => {
          toast({
            variant: "success",
            title: tr("재처리를 시작했습니다."),
            description: tr("완료되면 새 결과로 대체됩니다."),
          });
          resetForm();
          onOpenChange(false);
        },
        onError: (error) => {
          toast({
            variant: "error",
            title: tr("재처리에 실패했습니다."),
            description: isApiError(error) ? error.message : undefined,
          });
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("회의 재처리")}</DialogTitle>
          <DialogDescription>
            {trx(
              "“{0}” 회의를 처음부터 다시 처리합니다. 기존 전사·화자 분리 결과는 새 결과로 대체됩니다.",
              meeting.title ?? tr("제목 없음"),
            )}
          </DialogDescription>
        </DialogHeader>

        <SttLanguageField value={sttLanguage} onChange={setSttLanguage} />

        <ParticipantsField
          value={participants}
          onChange={setParticipants}
          onlyThem={onlyThem}
          onOnlyThemChange={setOnlyThem}
        />

        <SpeakerCountField
          value={typedBounds}
          onChange={setTypedBounds}
          auto={autoBounds}
        />

        <OverrideSection value={processing} onChange={setProcessing} />

        <DialogFooter>
          <DialogClose asChild>
            <Button
              type="button"
              variant="secondary"
              disabled={reprocess.isPending}
            >
              {tr("취소")}
            </Button>
          </DialogClose>
          <Button
            type="button"
            loading={reprocess.isPending}
            disabled={reprocess.isPending || !isSpeakerBoundsValid(speakers)}
            onClick={handleConfirm}
          >
            {tr("재처리 시작")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
