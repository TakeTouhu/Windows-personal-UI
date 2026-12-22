import { expect, test } from 'vitest';
import { cpuPercent, cpuTimes } from '../../src/main/systemStats';
import { formatStats } from '../../src/shared/stats';

const GB = 1024 ** 3;
const cpu = (idle: number, user: number) => ({ model: 'x', speed: 1, times: { user, nice: 0, sys: 0, idle, irq: 0 } });

test('cpuTimes: 全コアの idle と合計を足す', () => {
  expect(cpuTimes([cpu(100, 50), cpu(0, 50)])).toEqual({ idle: 100, total: 200 });
});

test('cpuPercent: 前回からの差で使用率を出す', () => {
  expect(cpuPercent({ idle: 100, total: 200 }, { idle: 130, total: 300 })).toBe(70);
  expect(cpuPercent({ idle: 100, total: 200 }, { idle: 100, total: 200 })).toBeNull();
  expect(cpuPercent({ idle: 0, total: 0 }, { idle: 0, total: 3 })).toBe(100);
});

test('formatStats: CPU 18% · RAM 11.4 / 32 GB', () => {
  expect(formatStats({ cpu: 18, memUsed: 11.4 * GB, memTotal: 32 * GB })).toBe('CPU 18% · RAM 11.4 / 32 GB');
  expect(formatStats({ cpu: null, memUsed: 2 * GB, memTotal: 15.6 * GB })).toBe('CPU --% · RAM 2.0 / 16 GB');
});
