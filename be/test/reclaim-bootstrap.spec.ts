import { ReaperService } from '../src/jobs/reaper.service';

describe('ReaperService.onApplicationBootstrap', () => {
  const pool = {} as never;
  const db = { pool } as never;
  const original = process.env.WORKER_ID;
  process.env.DATABASE_URL ??= 'postgres://x/y';
  afterEach(() => {
    if (original === undefined) delete process.env.WORKER_ID;
    else process.env.WORKER_ID = original;
  });

  it('reclaims with this run’s worker id when the app launched the API', async () => {
    process.env.WORKER_ID = 'desktop-abc';
    const jobs = { reclaimOrphaned: jest.fn().mockResolvedValue({ requeued: 2, failedLive: 1, failedInterrupted: 0 }) };
    const svc = new ReaperService(db, jobs as never);
    await svc.onApplicationBootstrap();
    expect(jobs.reclaimOrphaned).toHaveBeenCalledWith(pool, 'desktop-abc');
  });

  it('does nothing when WORKER_ID is absent (web deployment)', async () => {
    delete process.env.WORKER_ID;
    const jobs = { reclaimOrphaned: jest.fn() };
    const svc = new ReaperService(db, jobs as never);
    await svc.onApplicationBootstrap();
    expect(jobs.reclaimOrphaned).not.toHaveBeenCalled();
  });

  it('does nothing when WORKER_ID is not an app worker id', async () => {
    // 경계를 한 군데(`isAppWorkerId`)에서만 정한다. 터미널 worker의 신분으로 뜬 API가
    // 앱이 남긴 desktop-* 행을 건드리지 않는다.
    process.env.WORKER_ID = 'worker-1';
    const jobs = { reclaimOrphaned: jest.fn() };
    const svc = new ReaperService(db, jobs as never);
    await svc.onApplicationBootstrap();
    expect(jobs.reclaimOrphaned).not.toHaveBeenCalled();
  });

  it('does not stop startup when the reclaim query fails', async () => {
    process.env.WORKER_ID = 'desktop-abc';
    const jobs = { reclaimOrphaned: jest.fn().mockRejectedValue(new Error('boom')) };
    const svc = new ReaperService(db, jobs as never);
    await expect(svc.onApplicationBootstrap()).resolves.toBeUndefined();
  });
});

describe('ReaperService.reapScheduled', () => {
  afterEach(() => jest.useRealTimers());

  it('leaves running jobs alone until the Mac has been awake for a while', async () => {
    jest.useFakeTimers({ now: 0 });
    const jobs = { reapStale: jest.fn().mockResolvedValue({ requeued: 0, failed: 0 }) };
    const svc = new ReaperService({ pool: {} } as never, jobs as never);
    const reapsAt = async (minutes: number) => {
      jest.setSystemTime(minutes * 60_000);
      jobs.reapStale.mockClear();
      await svc.reapScheduled();
      return jobs.reapStale.mock.calls.length;
    };
    expect(await reapsAt(5)).toBe(1);
    expect(await reapsAt(10)).toBe(1);
    // 한 시간 잠들었다 74분에 깼다. 밀린 것이 바로 돌고, 1분 뒤에 제시간 것이 또 돈다.
    expect(await reapsAt(74)).toBe(0);
    expect(await reapsAt(75)).toBe(0);
    expect(await reapsAt(80)).toBe(1);
  });
});
