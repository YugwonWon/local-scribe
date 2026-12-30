/**
 * 그 포트를 쥔 것이 우리가 띄운 프로세스인지 판정한다. 틀리면 남의 API가 그 포트를 쥐고 있어도 앱이 그것을
 * 자기 자식으로 보고 준비됐다고 말한다.
 *
 * main.ts는 테스트가 불러올 수 없어 판정만 여기 둔다. lsof·ps 왕복은 process-tree.ts에, 배선은 main.ts에 있다.
 */

export interface OwnListenerDeps {
  /** 그 포트에서 실제로 LISTEN 중인 pid들 (process-tree.ts의 listenerPids — lsof -sTCP:LISTEN). */
  listeners(port: number): Promise<number[]>;
  /** rootPid의 자손, root는 빼고 (process-tree.ts의 descendantPids). */
  descendants(rootPid: number): Promise<Set<number>>;
}

/**
 * `pid === childPid`를 함께 보는 이유는 descendants(root)가 root를 빼고 돌려주기 때문이다.
 * packaged에서는 자식(utilityProcess 헬퍼)이 리스너 **자신**이라 이 항이 없으면 우리가 띄운
 * API를 남의 것으로 보고 영영 준비되지 않는다. dev에서는 자식이 pnpm이고 실제 리스너는
 * 손자라 자손 집합 쪽이 답한다.
 */
export function isOwnListener(
  owners: readonly number[],
  childPid: number,
  descendants: ReadonlySet<number>,
): boolean {
  return owners.some((pid) => pid === childPid || descendants.has(pid));
}

/**
 * 배선까지 포함한 판정. lsof/ps가 실패할 때 true로 열면 조회가 실패하는 모든 환경에서
 * 남의 리스너가 우리 것으로 통과한다.
 */
export async function verifyOwnListener(
  deps: OwnListenerDeps,
  port: number,
  childPid: number | undefined,
): Promise<boolean> {
  if (childPid === undefined) return false;
  try {
    const [owners, descendants] = await Promise.all([
      deps.listeners(port),
      deps.descendants(childPid),
    ]);
    return isOwnListener(owners, childPid, descendants);
  } catch {
    return false;
  }
}
