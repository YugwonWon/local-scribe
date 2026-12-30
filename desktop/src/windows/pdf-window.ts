import { BrowserWindow } from "electron";

/**
 * 회의록 HTML을 숨은 창에 띄워 A4 PDF로 찍는다. 창은 화면과 다른 세션을 쓰고 스크립트를 끈다 — 회의 내용이 섞인
 * HTML이라, 안에 무엇이 들어 있어도 실행되거나 앱의 저장소에 닿지 않게 한다.
 */
export async function printPdf(html: string): Promise<Uint8Array<ArrayBuffer>> {
  const w = new BrowserWindow({
    show: false,
    webPreferences: { partition: "pdf", javascript: false, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  try {
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    // Chromium은 2MB가 넘는 주소를 열지 않는다. 한국어 회의록으로 스무 시간쯤이라 그 앞에서 나누지 않고 실패로 알린다.
    await w.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(html).toString("base64")}`);
    const pdf = await w.webContents.printToPDF({
      pageSize: "A4",
      margins: { top: 0.75, bottom: 0.75, left: 0.75, right: 0.75 },
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate:
        '<div style="width:100%;text-align:center;font:8px sans-serif;color:#6b7280"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
    return new Uint8Array(pdf);
  } finally {
    w.destroy();
  }
}
