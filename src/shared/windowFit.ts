import { displayOf, FOOTER_H, GRID_H, GRID_PAD, GRID_W, HEADER_H, type Config, type DockPrefs, type Point, type Tile } from './types';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 以前の版の高さ: 横幅からグリッドが横 4 : 縦 3 になる高さ（CSS px）。高さのない設定を読むときに使う */
export function legacyHeight(width: number): number {
  const gridW = width - 2 * GRID_PAD;
  return HEADER_H + 2 * GRID_PAD + Math.round((gridW * GRID_H) / GRID_W) + FOOTER_H;
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

const contains = (wa: Box, p: Point) => p.x >= wa.x && p.x < wa.x + wa.width && p.y >= wa.y && p.y < wa.y + wa.height;

/**
 * ウィンドウの位置と縮小率。保存位置がどれかの作業領域（タスクバーを除く画面）の中ならそこに、
 * なければ fallback の作業領域の中央に置く。作業領域に入らない大きさなら、全体を同じ比率で縮める。
 */
export function placeWindow(size: { width: number; height: number }, saved: Point | null, workAreas: Box[], fallback: Box): { bounds: Box; zoom: number } {
  const home = saved ? workAreas.find((wa) => contains(wa, saved)) : undefined;
  const wa = home ?? fallback;
  const zoom = Math.min(1, wa.width / size.width, wa.height / size.height);
  const width = Math.min(Math.round(size.width * zoom), wa.width);
  const height = Math.min(Math.round(size.height * zoom), wa.height);
  const x = home && saved ? saved.x : wa.x + Math.round((wa.width - width) / 2);
  const y = home && saved ? saved.y : wa.y + Math.round((wa.height - height) / 2);
  return {
    bounds: { x: clamp(x, wa.x, wa.x + wa.width - width), y: clamp(y, wa.y, wa.y + wa.height - height), width, height },
    zoom,
  };
}

const dockKey = (t: Tile) => JSON.stringify([t.target, t.dock?.window ?? null]);

/** 画面側のタイルの「閉じられています」と「最小の大きさ」を、本体の値にする。登録先や使う窓が変わったら外す */
function keepDockOwned(r: Tile, main: Tile | undefined): Tile {
  if (displayOf(r) !== 'dock') return r;
  const same = main && displayOf(main) === 'dock' && dockKey(main) === dockKey(r) ? main.dock : undefined;
  const { closed: _c, min: _m, ...rest } = r.dock ?? {};
  const dock: DockPrefs = { ...rest };
  if (same?.closed) dock.closed = true;
  if (same?.min) dock.min = same.min;
  return { ...r, dock };
}

/**
 * 画面側から来た設定を保存するとき、本体が持ち主の値は本体のものを使う（画面側の値は古いことがある）。
 * ウィンドウ位置と、貼り付けた窓を利用者が閉じた印（dock.closed）、アプリの最小の大きさ（dock.min）。
 */
export function keepMainOwned(fromRenderer: Config, main: Config): Config {
  const byId = new Map(main.tiles.map((t) => [t.id, t]));
  return {
    ...fromRenderer,
    settings: { ...fromRenderer.settings, windowPosition: main.settings.windowPosition },
    tiles: fromRenderer.tiles.map((t) => keepDockOwned(t, byId.get(t.id))),
  };
}
