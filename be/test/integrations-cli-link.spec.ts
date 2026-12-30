import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectLink, type LinkFs, installLink, isLocalScribeLauncherPath, removeLink } from '../src/integrations/cli-link';
import { ConflictError } from '../src/integrations/errors';

const LAUNCHER = '/Applications/LocalScribe.app/Contents/Resources/cli/localscribe';
const OTHER = '/Old.app/Contents/Resources/cli/localscribe';

describe('cli-link', () => {
  let dir: string;
  let link: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), 'localscribe-link-'));
    link = join(dir, '.local', 'bin', 'localscribe');
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));
  const mk = async (target: string) => {
    await fs.mkdir(join(dir, '.local', 'bin'), { recursive: true });
    await fs.symlink(target, link);
  };

  it('isLocalScribeLauncherPath recognizes bundle and dev build only', () => {
    expect(isLocalScribeLauncherPath(LAUNCHER)).toBe(true);
    expect(isLocalScribeLauncherPath('/repo/desktop/build/cli/localscribe')).toBe(true);
    expect(isLocalScribeLauncherPath('/usr/local/bin/localscribe')).toBe(false);
    expect(isLocalScribeLauncherPath('/x/Contents/Resources/cli/other')).toBe(false);
  });

  it('absent when missing', async () => {
    expect(await inspectLink(link, LAUNCHER, fs)).toEqual({ kind: 'absent' });
  });

  it('current when points to launcher', async () => {
    await mk(LAUNCHER);
    expect(await inspectLink(link, LAUNCHER, fs)).toEqual({ kind: 'current' });
  });

  it('other_localscribe when points to another bundle', async () => {
    await mk(OTHER);
    expect(await inspectLink(link, LAUNCHER, fs)).toEqual({ kind: 'other_localscribe', target: OTHER });
  });

  it('replaces dangling localscribe link', async () => {
    await mk(OTHER);
    expect(await installLink(link, LAUNCHER, fs)).toEqual({ kind: 'current' });
    expect(await fs.readlink(link)).toBe(LAUNCHER);
    expect(await fs.readdir(join(dir, '.local', 'bin'))).toEqual(['localscribe']);
  });

  it('foreign regular file is 409', async () => {
    await fs.mkdir(join(dir, '.local', 'bin'), { recursive: true });
    await fs.writeFile(link, '#!/bin/sh\n');
    expect(await inspectLink(link, LAUNCHER, fs)).toEqual({ kind: 'foreign', target: link, isFile: true });
    await expect(installLink(link, LAUNCHER, fs)).rejects.toBeInstanceOf(ConflictError);
    expect(await fs.readFile(link, 'utf8')).toBe('#!/bin/sh\n');
  });

  it('foreign link is 409', async () => {
    await mk('/usr/local/bin/localscribe');
    await expect(installLink(link, LAUNCHER, fs)).rejects.toMatchObject({ target: '/usr/local/bin/localscribe' });
    expect(await fs.readlink(link)).toBe('/usr/local/bin/localscribe');
  });

  it('creates ~/.local/bin when missing', async () => {
    expect(await installLink(link, LAUNCHER, fs)).toEqual({ kind: 'current' });
    expect(await fs.readlink(link)).toBe(LAUNCHER);
  });

  it('remove deletes localscribe link, leaves foreign link alone', async () => {
    await mk(OTHER);
    await removeLink(link, LAUNCHER, fs);
    expect(await inspectLink(link, LAUNCHER, fs)).toEqual({ kind: 'absent' });

    await fs.symlink('/usr/local/bin/localscribe', link);
    await removeLink(link, LAUNCHER, fs);
    expect(await fs.readlink(link)).toBe('/usr/local/bin/localscribe');
  });

  describe('races between inspect and write', () => {
    it('absent, then a foreign file appears: 409 and file untouched', async () => {
      await fs.mkdir(join(dir, '.local', 'bin'), { recursive: true });
      const racing: LinkFs = {
        ...fs,
        symlink: async (t, p) => {
          await fs.writeFile(link, 'foreign');
          return fs.symlink(t, p);
        },
      };
      await expect(installLink(link, LAUNCHER, racing)).rejects.toBeInstanceOf(ConflictError);
      expect(await fs.readFile(link, 'utf8')).toBe('foreign');
    });

    it('other_localscribe, then it turns foreign before rename: 409 and foreign untouched', async () => {
      await mk(OTHER);
      const racing: LinkFs = {
        ...fs,
        symlink: async (t, p) => {
          await fs.unlink(link);
          await fs.symlink('/usr/local/bin/localscribe', link);
          return fs.symlink(t, p);
        },
      };
      await expect(installLink(link, LAUNCHER, racing)).rejects.toBeInstanceOf(ConflictError);
      expect(await fs.readlink(link)).toBe('/usr/local/bin/localscribe');
      expect(await fs.readdir(join(dir, '.local', 'bin'))).toEqual(['localscribe']);
    });
  });
});
