import { app } from 'electron';
import type { Target } from '../shared/types';

const cache = new Map<string, Promise<string | null>>();

function iconPath(target: Target): string | null {
  if (target.kind === 'path') return target.path;
  if (target.kind === 'app') return target.exePath ?? target.lnkPath ?? null;
  return null;
}

/** ファイル・アプリのアイコンを data URL で返す。取れなければ null（画面側で頭文字を表示）。 */
export function iconFor(target: Target): Promise<string | null> {
  const p = iconPath(target);
  if (!p) return Promise.resolve(null);
  let hit = cache.get(p);
  if (!hit) {
    hit = app
      .getFileIcon(p, { size: 'large' })
      .then((img) => (img.isEmpty() ? null : img.toDataURL()))
      .catch(() => null);
    cache.set(p, hit);
  }
  return hit;
}
