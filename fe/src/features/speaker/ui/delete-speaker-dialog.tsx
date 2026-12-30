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
import {
  useDeleteSpeaker,
  type SpeakerItem,
} from "@/features/speaker/api/speakers";
import { toErrorMessage } from "./error";
import { tr, trx } from "@/shared/i18n/tr";

type DeleteSpeakerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  speaker: SpeakerItem;
};

/** 화자 삭제 확인 다이얼로그. 진행 중 등록이나 회의 처리가 있으면 409 메시지를 토스트로 표출. */
export function DeleteSpeakerDialog({
  open,
  onOpenChange,
  speaker,
}: DeleteSpeakerDialogProps) {
  const del = useDeleteSpeaker();

  function handleDelete() {
    del.mutate(
      { id: speaker.id },
      {
        onSuccess: () => {
          toast({ title: tr("화자를 삭제했습니다."), variant: "success" });
          onOpenChange(false);
        },
        onError: (error) => {
          // 409(진행 중 등록) 등 서버 메시지를 그대로 표출하고 다이얼로그는 유지.
          toast({
            title: tr("화자 삭제 실패"),
            description: toErrorMessage(error),
            variant: "error",
          });
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("화자를 삭제하시겠습니까?")}</DialogTitle>
          <DialogDescription>
            {trx(
              "{0} 화자를 삭제하면 이 화자로 지정된 발언의 화자 지정이 해제됩니다. 이 작업은 되돌릴 수 없습니다.",
              <strong className="font-medium text-foreground">
                {speaker.name}
              </strong>,
            )}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost">{tr("취소")}</Button>
          </DialogClose>
          <Button
            variant="danger"
            loading={del.isPending}
            onClick={handleDelete}
          >
            {tr("삭제")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
