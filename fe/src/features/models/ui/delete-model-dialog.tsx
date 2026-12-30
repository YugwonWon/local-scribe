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
import { useDeleteModel } from "../api/models";
import type { ModelRow } from "../api/types";
import { formatBytes } from "@/shared/lib/format-bytes";
import { tr } from "@/shared/i18n/tr";

export function DeleteModelDialog({
  open,
  onOpenChange,
  row,
  label,
  onError,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  row: ModelRow;
  label: string;
  onError: (e: unknown) => void;
  /** 삭제 성공 시(다이얼로그를 닫기 전) 호출 — 오래된 충돌 문구를 지우는 용도. */
  onSuccess?: () => void;
}) {
  const del = useDeleteModel();
  const freed =
    row.sizeBytes !== null
      ? tr("{0}의 공간이 확보됩니다. ", formatBytes(row.sizeBytes))
      : "";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("모델 삭제")}</DialogTitle>
          <DialogDescription>
            {tr(
              "{0}를 삭제하시겠습니까? {1}다시 사용하려면 모델을 새로 다운로드해야 합니다.",
              label,
              freed,
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost">{tr("취소")}</Button>
          </DialogClose>
          <Button
            variant="danger"
            disabled={del.isPending}
            onClick={() =>
              del.mutate(
                { role: row.role, name: row.name, backend: row.backend },
                {
                  onSuccess: () => {
                    onOpenChange(false);
                    onSuccess?.();
                  },
                  onError: (e) => {
                    onOpenChange(false);
                    onError(e);
                  },
                },
              )
            }
          >
            {tr("지우기")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
