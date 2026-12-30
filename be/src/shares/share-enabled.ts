const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);

/**
 * 이 Mac 안에서만 닿는 실행인가 (공유 활성 조건). 로컬 API 접근 제어는 브라우저만 막을 뿐 인증이
 * 아니다 — Origin 없는 요청(curl 등)은 통과한다. loopback 바인드면 그런 요청은 같은 Mac에서만 오지만,
 * `HOST=0.0.0.0`이면 네트워크의 누구나 공유를 만들고 키를 읽게 된다. 그래서 loopback일 때만 켠다.
 */
export function localOnly(env: { HOST: string }): boolean {
  return LOOPBACK.has(env.HOST);
}

/** 공유는 공유 서버 주소를 따로 준 실행에서만 켠다. 배포한 앱에는 주소가 없다. */
export function shareEnabled(env: { HOST: string; SHARE_API_URL: string }): boolean {
  return localOnly(env) && env.SHARE_API_URL !== '';
}
