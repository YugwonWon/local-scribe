import type { LocalScribeClient } from './client';
import type { ConnectionResult } from './connection';
import type { Lang } from './messages';
import type { Out } from './output';

export interface RunIo {
  stdout: Out;
  stderr: Out;
  env: NodeJS.ProcessEnv;
  now(): Date;
  signal?: AbortSignal;
  userDataDir?: string;
  connect?: () => Promise<ConnectionResult>;
  createClient?: (baseUrl: string) => LocalScribeClient;
  waitIntervalMs?: number;
}

export interface Ctx {
  client: LocalScribeClient;
  io: RunIo;
  lang: Lang;
  json: boolean;
  state: { waitingId?: string };
}
