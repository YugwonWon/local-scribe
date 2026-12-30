import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DatabaseService } from '../database/database.service';
import { JobsRepository } from './jobs.repository';
import { isAppWorkerId } from './worker-identity';
import { loadEnv } from '../config/env';

/** 다섯 분마다 도는 것이 이보다 늦게 돌았으면 그사이 맥이 잠들었다. */
const SLEPT_MS = 6 * 60_000;
/** 깨어난 뒤 살아 있는 워커가 신호(30초마다)를 다시 보낼 때까지 기다리는 시간. */
const WAKE_GRACE_MS = 2 * 60_000;

@Injectable()
export class ReaperService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ReaperService.name);
  private lastTick = Infinity;
  private wokeAt = -Infinity;
  constructor(private readonly db: DatabaseService, private readonly jobs: JobsRepository) {}

  /**
   * 앞 실행이 남긴 job 회수 — 기동 시 1회. 크론 `reap()`과 역할이 갈린다:
   * 이쪽은 "앞 실행이 남긴 것", 저쪽은 "이번 실행 중에 죽은 것"이다.
   *
   * 실패해도 기동을 막지 않는다. 회수는 복구 가속이지 기동 조건이 아니며,
   * 실패하면 30분 reaper가 같은 일을 한다.
   */
  async onApplicationBootstrap(): Promise<void> {
    const workerId = loadEnv().WORKER_ID;
    // 값이 있어도 **앱이 띄운 신분일 때만** 돈다. 회수 SQL도 `desktop-` 행만 고르지만,
    // 경계를 한 군데서만 정해야 나중에 접두사가 바뀔 때 두 곳이 갈라지지 않는다.
    if (workerId === undefined || !isAppWorkerId(workerId)) return;
    try {
      const res = await this.jobs.reclaimOrphaned(this.db.pool, workerId);
      if (res.requeued || res.failedLive || res.failedInterrupted) {
        this.logger.warn(
          `reclaim: requeued=${res.requeued} failedLive=${res.failedLive} failedInterrupted=${res.failedInterrupted}`,
        );
      }
    } catch (e) {
      this.logger.error(`reclaim failed, leaving it to the stale reaper: ${String(e)}`);
    }
  }

  /** 잠든 동안에는 살아 있는 작업의 신호도 끊긴다. 깨자마자 거두면 그 작업을 처음부터 다시 하게 된다. */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async reapScheduled() {
    const now = Date.now();
    if (now - this.lastTick > SLEPT_MS) this.wokeAt = now;
    this.lastTick = now;
    if (now - this.wokeAt >= WAKE_GRACE_MS) await this.reap();
  }

  async reap() {
    const res = await this.jobs.reapStale(this.db.pool, loadEnv().REAPER_STALE_MINUTES);
    if (res.requeued || res.failed) {
      this.logger.warn(`reaper: requeued=${res.requeued} failed=${res.failed}`);
    }
  }
}
