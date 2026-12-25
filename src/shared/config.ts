import { normalizeAccelerator } from './accelerator';
import { canPlace } from './layout';
import { dockability } from './dockable';
import { findPreset } from './presets';
import { legacyHeight } from './windowFit';
import {
  DEFAULT_SETTINGS,
  PANEL_MAX,
  PANEL_MIN,
  PANEL_MIN_H,
  PANEL_MAX_H,
  type Config,
  type DockPrefs,
  type Point,
  type Settings,
  type Target,
  type Tile,
  type Trigger,
} from './types';
import { isLaunchableUrl } from './url';

/**
 * dropped: 捨てたグリッドの数。repaired: 使えない値を消した数（ホットキー・登録先など、ユーザーの入力が失われたもの）。
 */
export type ParseResult = { ok: true; config: Config; dropped: number; repaired: number } | { ok: false; error: string };

/** 直した数を数える入れ物 */
interface Repairs {
  n: number;
}

/** 文字列のホットキーを確かめる。使えなければ null にして数える。 */
function parseHotkey(v: unknown, rep: Repairs): string | null {
  if (!nonEmpty(v)) return null;
  const acc = normalizeAccelerator(v);
  if (!acc) rep.n++;
  return acc;
}

function sample(id: string, label: string, presetId: string, x: number, y: number): Tile {
  return { id, label, x, y, w: 20, h: 20, trigger: 'double', hotkey: null, target: { kind: 'system', presetId } };
}

export function defaultConfig(): Config {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    tiles: [
      sample('sample-1', '設定', 'settings-home', 0, 0),
      sample('sample-2', 'エクスプローラー', 'explorer', 20, 0),
      sample('sample-3', 'ダウンロード', 'downloads', 40, 0),
      sample('sample-4', '電卓', 'calc', 0, 20),
      sample('sample-5', 'タスクマネージャー', 'taskmgr', 20, 20),
    ],
  };
}

type Obj = Record<string, unknown>;
const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** ウィンドウ位置。左や上のモニターでは負の座標になるので、有限の数なら受け入れる */
function parsePoint(v: unknown): Point | null {
  if (!isObj(v) || !finite(v.x) || !finite(v.y)) return null;
  return { x: Math.round(v.x), y: Math.round(v.y) };
}

function parseSettings(raw: unknown, rep: Repairs): Settings {
  const s = isObj(raw) ? raw : {};
  const out: Settings = { ...DEFAULT_SETTINGS };
  out.panelHotkey = parseHotkey(s.panelHotkey, rep) ?? DEFAULT_SETTINGS.panelHotkey;
  if (typeof s.panelSize === 'number' && Number.isFinite(s.panelSize)) {
    out.panelSize = Math.min(Math.max(Math.round(s.panelSize), PANEL_MIN), PANEL_MAX);
  }
  // 高さのない以前の設定は、それまでの 4:3 の高さを引き継ぐ（見た目は変わらない）
  const h = finite(s.panelHeight) ? Math.round(s.panelHeight) : legacyHeight(out.panelSize);
  out.panelHeight = Math.min(Math.max(h, PANEL_MIN_H), PANEL_MAX_H);
  if (typeof s.alwaysOnTop === 'boolean') out.alwaysOnTop = s.alwaysOnTop;
  if (typeof s.launchAtLogin === 'boolean') out.launchAtLogin = s.launchAtLogin;
  out.windowPosition = parsePoint(s.windowPosition);
  // 以前の版の hideOnBlur / hideAfterLaunch は使わなくなったので黙って捨てる（直した数には数えない）
  return out;
}

function parseTarget(raw: unknown): Target | null {
  if (!isObj(raw)) return null;
  switch (raw.kind) {
    case 'app': {
      if (!nonEmpty(raw.appId) || !nonEmpty(raw.name)) return null;
      const t: Target = { kind: 'app', appId: raw.appId, name: raw.name };
      if (nonEmpty(raw.lnkPath)) t.lnkPath = raw.lnkPath;
      if (nonEmpty(raw.exePath)) t.exePath = raw.exePath;
      return t;
    }
    case 'system':
      return nonEmpty(raw.presetId) && findPreset(raw.presetId) ? { kind: 'system', presetId: raw.presetId } : null;
    case 'path': {
      if (!nonEmpty(raw.path)) return null;
      const t: Target = { kind: 'path', path: raw.path };
      if (nonEmpty(raw.args)) t.args = raw.args;
      return t;
    }
    case 'url':
      return typeof raw.url === 'string' && isLaunchableUrl(raw.url) ? { kind: 'url', url: raw.url } : null;
    default:
      return null;
  }
}

/** 構造が壊れているグリッドは null（捨てる）。呼び出し方などの軽い不備は既定値で直す。以前の版の color は捨てる。 */
function parseTile(raw: unknown, kept: Tile[], rep: Repairs): Tile | null {
  if (!isObj(raw)) return null;
  const { id, x, y, w, h } = raw;
  if (!nonEmpty(id) || kept.some((t) => t.id === id)) return null;
  if (typeof x !== 'number' || typeof y !== 'number' || typeof w !== 'number' || typeof h !== 'number') return null;
  const rect = { x, y, w, h };
  if (!canPlace(rect, kept)) return null;
  const target = parseTarget(raw.target);
  if (raw.target != null && !target) rep.n++;
  return {
    id,
    ...rect,
    label: typeof raw.label === 'string' ? raw.label : '',
    trigger: raw.trigger === 'single' || raw.trigger === 'double' ? (raw.trigger as Trigger) : 'double',
    hotkey: parseHotkey(raw.hotkey, rep),
    target,
    ...parseDisplay(raw, target, rep),
  };
}

/** 表示のしかた。貼り付けられない登録先の 'dock' は「クリックで起動」に直す */
function parseDisplay(raw: Record<string, unknown>, target: Target | null, rep: Repairs): Pick<Tile, 'display' | 'dock'> {
  if (raw.display !== 'dock') return {};
  if (!dockability(target).ok) {
    rep.n++;
    return {};
  }
  const dock: DockPrefs = {};
  const d = raw.dock;
  let bad = d != null && !isObj(d);
  if (isObj(d)) {
    if (typeof d.window === 'string') dock.window = d.window;
    else if (d.window !== undefined) bad = true;
    if (typeof d.closed === 'boolean') dock.closed = d.closed;
    else if (d.closed !== undefined) bad = true;
    const m = d.min;
    if (isObj(m) && finite(m.width) && finite(m.height) && m.width > 0 && m.height > 0) {
      dock.min = { width: Math.round(m.width), height: Math.round(m.height) };
    } else if (m !== undefined) bad = true;
  }
  // 不正な項目が複数あっても、1 つのグリッドの修理は 1 件と数える
  if (bad) rep.n++;
  return { display: 'dock', dock };
}

export function parseConfig(raw: unknown): ParseResult {
  if (!isObj(raw)) return { ok: false, error: '設定の形式が正しくありません' };
  if (raw.version !== 1) return { ok: false, error: `対応していないバージョンです（${String(raw.version)}）` };
  const tiles: Tile[] = [];
  const rep: Repairs = { n: 0 };
  let dropped = 0;
  for (const t of Array.isArray(raw.tiles) ? raw.tiles : []) {
    const tile = parseTile(t, tiles, rep);
    if (tile) tiles.push(tile);
    else dropped++;
  }
  const settings = parseSettings(raw.settings, rep);
  return { ok: true, config: { version: 1, settings, tiles }, dropped, repaired: rep.n };
}
