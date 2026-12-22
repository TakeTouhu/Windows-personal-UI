/** CPU とメモリの使用量（メモリはバイト） */
export interface SystemStats {
  /** 前回からの CPU 使用率（0〜100）。比べる前回がなければ null */
  cpu: number | null;
  memUsed: number;
  memTotal: number;
}

const GB = 1024 ** 3;

/** 下の帯の表示: CPU 18% · RAM 11.4 / 32 GB */
export function formatStats(s: SystemStats): string {
  const cpu = s.cpu === null ? '--' : String(s.cpu);
  return `CPU ${cpu}% · RAM ${(s.memUsed / GB).toFixed(1)} / ${Math.round(s.memTotal / GB)} GB`;
}
