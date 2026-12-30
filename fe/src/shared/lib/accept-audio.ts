import { toast } from "@/shared/ui/use-toast";
import { tr } from "@/shared/i18n/tr";

/** 서버와 같은 기준(`audio/*`)으로 고른 파일을 거른다. 아니면 알리고 null을 돌려준다. */
export function acceptAudio(file: File | undefined): File | null {
  if (!file) return null;
  if (file.type.startsWith("audio/")) return file;
  toast({
    variant: "error",
    title: tr("오디오 파일만 업로드할 수 있습니다"),
    description: file.name,
  });
  return null;
}
