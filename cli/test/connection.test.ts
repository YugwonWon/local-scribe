import { describe, expect, it } from 'vitest';
import { anyLocalScribeRunning, defaultUserDataDir, isAppProcess, isCliProcess, isLocalScribePid, resolveConnection } from '../src/connection';

const API = JSON.stringify({ port: 4123, app_pid: 100, instance: 'n1', version: '0.2.3' });

function deps(over: Partial<Parameters<typeof resolveConnection>[0]> = {}) {
  return {
    env: {},
    userDataDir: '/ud',
    readFile: async () => API as string | null,
    isLocalScribePid: async () => true,
    anyLocalScribeRunning: async () => false,
    fetchHealth: async () => ({ instance: 'n1' }) as { instance: string | null } | null,
    ...over,
  };
}

describe('resolveConnection', () => {
  it('env LOCALSCRIBE_API_URL wins and skips the nonce check', async () => {
    let asked = '';
    const r = await resolveConnection(
      deps({
        env: { LOCALSCRIBE_API_URL: 'http://localhost:3000/api' },
        readFile: async () => {
          throw new Error('must not read api.json');
        },
        fetchHealth: async (u) => {
          asked = u;
          return { instance: null };
        },
      }),
    );
    expect(r).toEqual({ kind: 'ok', baseUrl: 'http://localhost:3000/api' });
    expect(asked).toBe('http://localhost:3000/api');
  });

  it('env url with failing health is starting', async () => {
    const r = await resolveConnection(
      deps({ env: { LOCALSCRIBE_API_URL: 'http://x/api' }, fetchHealth: async () => null }),
    );
    expect(r).toEqual({ kind: 'starting' });
  });

  it('no api.json and no localscribe process is not_running', async () => {
    expect(await resolveConnection(deps({ readFile: async () => null }))).toEqual({ kind: 'not_running' });
  });

  it('no api.json but localscribe running is starting', async () => {
    const r = await resolveConnection(deps({ readFile: async () => null, anyLocalScribeRunning: async () => true }));
    expect(r).toEqual({ kind: 'starting' });
  });

  it('dead app_pid is not_running', async () => {
    expect(await resolveConnection(deps({ isLocalScribePid: async () => false }))).toEqual({ kind: 'not_running' });
  });

  it('nonce mismatch is starting', async () => {
    const r = await resolveConnection(deps({ fetchHealth: async () => ({ instance: 'old' }) }));
    expect(r).toEqual({ kind: 'starting' });
  });

  it('health null is starting', async () => {
    expect(await resolveConnection(deps({ fetchHealth: async () => null }))).toEqual({ kind: 'starting' });
  });

  it('ok returns the loopback api url', async () => {
    expect(await resolveConnection(deps())).toEqual({ kind: 'ok', baseUrl: 'http://127.0.0.1:4123/api' });
  });

  it('reads api.json from userDataDir', async () => {
    let path = '';
    await resolveConnection(deps({ readFile: async (p) => ((path = p), API) }));
    expect(path).toBe('/ud/api.json');
  });

  it('malformed json is treated as absent', async () => {
    const r = await resolveConnection(deps({ readFile: async () => '{"port": 12' }));
    expect(r).toEqual({ kind: 'not_running' });
    const r2 = await resolveConnection(
      deps({ readFile: async () => '{"port":"x"}', anyLocalScribeRunning: async () => true }),
    );
    expect(r2).toEqual({ kind: 'starting' });
  });
});

describe('defaultUserDataDir', () => {
  it('is the macOS LocalScribe app support dir', () => {
    expect(defaultUserDataDir()).toMatch(/Library\/Application Support\/LocalScribe$/);
  });
});

// `ps -axo pid=,args=`가 실제로 찍는 모양. 런처는 번들의 LocalScribe 바이너리를 ELECTRON_RUN_AS_NODE로 다시 쓴다.
const PS = {
  app: '  812 /Applications/LocalScribe.app/Contents/MacOS/LocalScribe',
  appSpaced: ' 813 /Volumes/My Disk/LocalScribe.app/Contents/MacOS/LocalScribe --some-flag',
  helper: '  900 /Applications/LocalScribe.app/Contents/Frameworks/LocalScribe Helper (Renderer).app/Contents/MacOS/LocalScribe Helper (Renderer) --type=renderer',
  cli: ' 1201 /Applications/LocalScribe.app/Contents/Resources/cli/../../MacOS/LocalScribe /Applications/LocalScribe.app/Contents/Resources/cli/localscribe.cjs mcp',
  cliDirect: ' 1202 /Applications/LocalScribe.app/Contents/MacOS/LocalScribe /Applications/LocalScribe.app/Contents/Resources/cli/localscribe.cjs status',
  devCli: ' 1300 node /Users/me/local-scribe/desktop/build/cli/localscribe.cjs mcp',
  devApp: ' 1400 /Users/me/local-scribe/desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron .',
  unrelated: '  77 /usr/sbin/cfprefsd agent',
  lookalike: '  78 /Applications/LocalScribeX.app/Contents/MacOS/LocalScribeX',
};
const argsOf = (line: string) => line.trim().replace(/^\d+\s+/, '');

describe('process predicates', () => {
  it('isAppProcess: only the installed app main binary, not helpers, cli or others', () => {
    expect(isAppProcess(argsOf(PS.app))).toBe(true);
    expect(isAppProcess(argsOf(PS.appSpaced))).toBe(true);
    expect(isAppProcess(argsOf(PS.helper))).toBe(false);
    expect(isAppProcess(argsOf(PS.cli))).toBe(false);
    expect(isAppProcess(argsOf(PS.cliDirect))).toBe(false);
    expect(isAppProcess(argsOf(PS.devCli))).toBe(false);
    expect(isAppProcess(argsOf(PS.unrelated))).toBe(false);
    expect(isAppProcess(argsOf(PS.lookalike))).toBe(false);
  });

  it('isCliProcess: any process running localscribe.cjs', () => {
    expect(isCliProcess(argsOf(PS.cli))).toBe(true);
    expect(isCliProcess(argsOf(PS.cliDirect))).toBe(true);
    expect(isCliProcess(argsOf(PS.devCli))).toBe(true);
    expect(isCliProcess(argsOf(PS.app))).toBe(false);
    expect(isCliProcess(argsOf(PS.devApp))).toBe(false);
  });
});

describe('process wrappers (injected exec)', () => {
  const exec = (out: string | null) => {
    const calls: string[][] = [];
    const fn = async (cmd: string, args: string[]) => (calls.push([cmd, ...args]), out);
    return { fn, calls };
  };

  it('anyLocalScribeRunning lists every process and is false when only cli processes run', async () => {
    const e = exec([PS.cli, PS.cliDirect, PS.helper, PS.unrelated].join('\n') + '\n');
    expect(await anyLocalScribeRunning(e.fn)).toBe(false);
    expect(e.calls).toEqual([['ps', '-axo', 'pid=,args=']]);
  });

  it('anyLocalScribeRunning is true with the app main process among cli processes', async () => {
    expect(await anyLocalScribeRunning(exec([PS.cli, PS.app].join('\n')).fn)).toBe(true);
  });

  it('anyLocalScribeRunning is false when ps fails', async () => {
    expect(await anyLocalScribeRunning(exec(null).fn)).toBe(false);
  });

  it('isLocalScribePid asks ps for that pid only', async () => {
    const e = exec(argsOf(PS.app) + '\n');
    expect(await isLocalScribePid(812, e.fn)).toBe(true);
    expect(e.calls).toEqual([['ps', '-o', 'args=', '-p', '812']]);
  });

  it('isLocalScribePid rejects a reused pid that is now a cli process', async () => {
    expect(await isLocalScribePid(1201, exec(argsOf(PS.cli)).fn)).toBe(false);
  });

  it('isLocalScribePid accepts the dev Electron app (identity is proved by the nonce)', async () => {
    expect(await isLocalScribePid(1400, exec(argsOf(PS.devApp)).fn)).toBe(true);
  });

  it('isLocalScribePid is false for a dead pid (ps fails) or empty output', async () => {
    expect(await isLocalScribePid(5, exec(null).fn)).toBe(false);
    expect(await isLocalScribePid(5, exec('\n').fn)).toBe(false);
  });
});
