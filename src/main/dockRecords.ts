import fs from 'node:fs';
import path from 'node:path';
import type { DockRecord } from './dock';
import type { PxBox } from './win/dockWindow';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isBox = (v: unknown): v is PxBox => isObj(v) && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(v[k]));

/** docked.json の中身から、正しい記録だけを取り出す */
export function parseDockRecords(raw: unknown): DockRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r): DockRecord[] => {
    if (!isObj(r) || typeof r.tileId !== 'string' || typeof r.hwnd !== 'string' || !/^\d+$/.test(r.hwnd)) return [];
    if (!Number.isInteger(r.pid)) return [];
    if (r.original !== null && !isBox(r.original)) return [];
    const original = r.original === null ? null : { x: r.original.x, y: r.original.y, width: r.original.width, height: r.original.height };
    return [{ tileId: r.tileId, hwnd: r.hwnd, pid: r.pid as number, original }];
  });
}

/** userData/docked.json に読み書きする。失敗は無視する（記録がなくても貼り付けは動く） */
export function dockRecordFile(dir: string): { load(): DockRecord[]; save(r: DockRecord[]): void } {
  const file = path.join(dir, 'docked.json');
  return {
    load: () => {
      try {
        return parseDockRecords(JSON.parse(fs.readFileSync(file, 'utf8')));
      } catch {
        return [];
      }
    },
    save: (records) => {
      try {
        fs.writeFileSync(file, JSON.stringify(records, null, 2));
      } catch {
        // 記録できなくても続ける
      }
    },
  };
}
