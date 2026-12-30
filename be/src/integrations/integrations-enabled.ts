import { localOnly } from '../shares/share-enabled';

/**
 * 연동 API(설정 화면의 CLI 링크·MCP 등록)를 켤 수 있는가. 홈 디렉터리의 파일을 만지므로
 * 공유와 같은 이유로 loopback일 때만 켜고, 거기에 앱이 런처 경로(`LOCALSCRIBE_CLI_LAUNCHER`)를 알려 줬을 때만이다.
 */
export function integrationsEnabled(env: {
  HOST: string;
  LOCALSCRIBE_CLI_LAUNCHER?: string;
}): boolean {
  return localOnly(env) && !!env.LOCALSCRIBE_CLI_LAUNCHER;
}
