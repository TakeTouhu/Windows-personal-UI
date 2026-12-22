import { formatAccelerator } from './accelerator';
import { findPreset } from './presets';
import type { Target, Tile } from './types';

/** タイル右上の種類ラベル */
export type TileKind = 'APP' | 'SYS' | 'DIR' | 'FILE' | 'URL';
/** 上の帯の種類タブ */
export type Category = 'all' | 'app' | 'system' | 'files' | 'url';

/** 本体が調べて返す、登録先の情報 */
export interface TargetInfo {
  /** Windows から取ったアイコン（data URL）。取れなければ null */
  icon: string | null;
  /** フォルダーなら true、ファイルなら false、調べられなければ null */
  isDir: boolean | null;
  /** プリセットのフォルダーの実際の場所。なければ null */
  location: string | null;
}

/** 起動できるファイルとして扱う拡張子 */
const EXECUTABLE = new Set(['.exe', '.com', '.bat', '.cmd', '.lnk', '.msc']);

function extensionOf(path: string): string | null {
  const name = path.split(/[\\/]/).pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : null;
}

export function tileKind(target: Target, isDir: boolean | null): TileKind {
  switch (target.kind) {
    case 'app':
      return 'APP';
    case 'url':
      return 'URL';
    case 'system':
      return findPreset(target.presetId)?.kind ?? 'SYS';
    case 'path': {
      if (isDir === true) return 'DIR';
      const ext = extensionOf(target.path);
      if (ext && EXECUTABLE.has(ext)) return 'APP';
      if (isDir === false) return 'FILE';
      // 調べられないときは拡張子で決める
      return ext ? 'FILE' : 'DIR';
    }
  }
}

export function categoryOf(kind: TileKind): Exclude<Category, 'all'> {
  switch (kind) {
    case 'APP':
      return 'app';
    case 'SYS':
      return 'system';
    case 'URL':
      return 'url';
    case 'DIR':
    case 'FILE':
      return 'files';
  }
}

export function inCategory(tile: Tile, cat: Category, isDir: boolean | null): boolean {
  if (cat === 'all') return true;
  return tile.target !== null && categoryOf(tileKind(tile.target, isDir)) === cat;
}

const fold = (s: string) => s.normalize('NFKC').toLowerCase();

/** 検索の対象にする文字列: 名前と登録先（パス・URL・アプリ名・プリセット名） */
function searchText(tile: Tile): string[] {
  const out = [tile.label];
  const t = tile.target;
  if (!t) return out;
  if (t.kind === 'path') out.push(t.path);
  else if (t.kind === 'url') out.push(t.url);
  else if (t.kind === 'app') out.push(t.name);
  else {
    const p = findPreset(t.presetId);
    if (p) out.push(p.label);
  }
  return out;
}

export function matchesQuery(tile: Tile, query: string): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  return searchText(tile).some((s) => fold(s).includes(q));
}

export const formatHotkey = formatAccelerator;

function domainOf(url: string): string {
  try {
    const u = new URL(url);
    return u.host || url;
  } catch {
    return url;
  }
}

/** タイルの下に出す補足。ホットキーがあればそれ、なければ登録先の短い説明 */
export function subtitle(tile: Tile, info: TargetInfo | null): string {
  if (tile.hotkey) return formatHotkey(tile.hotkey);
  const t = tile.target;
  if (!t) return '未設定';
  switch (t.kind) {
    case 'path':
      return t.path;
    case 'url':
      return domainOf(t.url);
    case 'app':
      return 'アプリ';
    case 'system': {
      const p = findPreset(t.presetId);
      if (!p) return '';
      if (p.shortcut) return p.shortcut;
      if (p.kind === 'DIR') return info?.location ?? 'Windows のフォルダー';
      return p.category;
    }
  }
}

/** 条件に合うタイルのうち、一番上（同じ高さなら一番左）のもの */
export function firstMatch(tiles: Tile[], pred: (t: Tile) => boolean): Tile | null {
  let best: Tile | null = null;
  for (const t of tiles) {
    if (!pred(t)) continue;
    if (!best || t.y < best.y || (t.y === best.y && t.x < best.x)) best = t;
  }
  return best;
}

const FALLBACK: Record<TileKind, string> = { APP: 'apps', SYS: 'settings', DIR: 'folder', FILE: 'description', URL: 'language' };

/** アイコンが取れないときの記号（Material Symbols の名前） */
export function fallbackSymbol(kind: TileKind): string {
  return FALLBACK[kind];
}

export type TileLayout = 'icon' | 'compact' | 'normal' | 'wide' | 'large';

/** タイルの大きさ（目盛り）から中身の並べ方を決める。横長は幅が高さの 2 倍以上 */
export function tileLayout(w: number, h: number): TileLayout {
  if (Math.min(w, h) < 8) return 'icon';
  if (h < 14) return w >= 2 * h ? 'wide' : 'compact';
  if (w >= 2 * h) return 'wide';
  if (w >= 36 && h >= 36) return 'large';
  return 'normal';
}
