import { findPreset } from '../shared/presets';
import type { Target } from '../shared/types';

export const NEW_TILE_LABEL = '新しいグリッド';

/** パスの最後の名前から拡張子を除いたもの（グリッドの表示名に使う） */
export function labelFromPath(p: string): string {
  const base = p.split(/[\\/]/).filter(Boolean).pop() ?? p;
  const stem = base.replace(/\.[^.]+$/, '');
  return stem || base;
}

/** URL のホスト名（取れなければ URL そのもの） */
export function labelFromUrl(url: string): string {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

/** 登録先から自然に決まる表示名 */
export function naturalLabel(target: Target): string {
  switch (target.kind) {
    case 'app':
      return target.name;
    case 'system':
      return findPreset(target.presetId)?.label ?? '';
    case 'path':
      return labelFromPath(target.path);
    case 'url':
      return labelFromUrl(target.url);
  }
}

/** ダイアログに出す「登録先」の説明 */
export function describeTarget(target: Target | null): string {
  if (!target) return '未設定';
  switch (target.kind) {
    case 'app':
      return `${target.name}（アプリ）`;
    case 'system':
      return `${findPreset(target.presetId)?.label ?? target.presetId}（Windows の機能）`;
    case 'path':
      return target.path;
    case 'url':
      return target.url;
  }
}
