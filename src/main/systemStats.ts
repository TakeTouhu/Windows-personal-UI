import os from 'node:os';
import type { SystemStats } from '../shared/stats';

export interface CpuTimes {
  idle: number;
  total: number;
}

export function cpuTimes(cpus: Pick<os.CpuInfo, 'times'>[]): CpuTimes {
  let idle = 0;
  let total = 0;
  for (const { times } of cpus) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

/** 2 回の計測の差から CPU 使用率（0〜100 の整数）を出す。差がなければ null */
export function cpuPercent(prev: CpuTimes, next: CpuTimes): number | null {
  const total = next.total - prev.total;
  if (total <= 0) return null;
  const busy = total - (next.idle - prev.idle);
  return Math.min(100, Math.max(0, Math.round((busy / total) * 100)));
}

/** 呼ぶたびに、前回の呼び出しからの CPU 使用率と今のメモリ使用量を返す関数を作る */
export function createStatsSampler(): () => SystemStats {
  let prev = cpuTimes(os.cpus());
  return () => {
    const next = cpuTimes(os.cpus());
    const cpu = cpuPercent(prev, next);
    prev = next;
    const memTotal = os.totalmem();
    return { cpu, memUsed: memTotal - os.freemem(), memTotal };
  };
}
