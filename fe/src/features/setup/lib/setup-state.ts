/**
 * 초기 설정을 마쳤는가. 값은 이 Mac의 화면 저장소에 둔다 — 앱을 새 버전으로 바꿔도 남고, 사용자마다 자기 Mac에서
 * 한 번씩 거친다. 설정 화면의 "초기 설정 다시 하기"는 이벤트로 창을 다시 연다.
 */
const DONE_KEY = "localscribe:setup-done";
const OPEN_EVENT = "localscribe:open-setup";

export function isSetupDone(): boolean {
  try {
    return localStorage.getItem(DONE_KEY) === "1";
  } catch {
    // 저장소를 못 쓰면 매번 뜨는 것보다 안 뜨는 편이 낫다.
    return true;
  }
}

export function markSetupDone(): void {
  try {
    localStorage.setItem(DONE_KEY, "1");
  } catch {
    // 저장하지 못하면 다음에 한 번 더 뜰 뿐이다.
  }
}

export function openSetup(): void {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

export function onOpenSetup(listener: () => void): () => void {
  window.addEventListener(OPEN_EVENT, listener);
  return () => window.removeEventListener(OPEN_EVENT, listener);
}
