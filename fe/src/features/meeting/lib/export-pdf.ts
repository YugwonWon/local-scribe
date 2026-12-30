import { tr } from "@/shared/i18n/tr";
/**
 * HTML 문서를 PDF로 바꾼다. 변환은 데스크톱 앱이 자기 안의 브라우저 엔진으로 한다
 * (`desktop/src/windows/app-protocol.ts`의 `__pdf`). 웹으로 띄운 화면에는 이 길이 없다.
 */
export async function htmlToPdf(html: string): Promise<Blob> {
  const response = await fetch("/__pdf", { method: "POST", body: html });
  if (!response.ok) throw new Error(tr("PDF 변환 실패 ({0})", response.status));
  return response.blob();
}
