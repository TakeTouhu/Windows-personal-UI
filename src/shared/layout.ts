import { GRID_H, GRID_W, MIN_TILE, QUICK_SIZES, SNAP_UNITS, type Point, type QuickSize, type Rect, type Tile } from './types';

export interface Guide {
  /** x: 縦線（x 座標が pos）、y: 横線（y 座標が pos）。単位は目盛り。 */
  axis: 'x' | 'y';
  pos: number;
}

export interface SnapResult {
  rect: Rect;
  guides: Guide[];
}

export interface ResizeEdges {
  left?: boolean;
  right?: boolean;
  top?: boolean;
  bottom?: boolean;
}

export type MatchMode = 'both' | 'width' | 'height';
export type MatchResult = { ok: true; rect: Rect } | { ok: false; reason: 'overlap' | 'out-of-bounds' };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
/** パネルの縁に重なるガイドは見えないので出さない */
const visibleGuide = (pos: number | null, limit: number): pos is number => pos !== null && pos > 0 && pos < limit;

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function inBounds(r: Rect): boolean {
  const ints = [r.x, r.y, r.w, r.h].every(Number.isInteger);
  return ints && r.x >= 0 && r.y >= 0 && r.w >= MIN_TILE && r.h >= MIN_TILE && r.x + r.w <= GRID_W && r.y + r.h <= GRID_H;
}

export function canPlace(r: Rect, tiles: Tile[], ignoreId?: string): boolean {
  if (!inBounds(r)) return false;
  return tiles.every((t) => t.id === ignoreId || !overlaps(r, t));
}

export function rectFromPoints(a: Point, b: Point): Rect {
  const ax = clamp(a.x, 0, GRID_W);
  const bx = clamp(b.x, 0, GRID_W);
  const ay = clamp(a.y, 0, GRID_H);
  const by = clamp(b.y, 0, GRID_H);
  const x1 = Math.floor(Math.min(ax, bx));
  const x2 = Math.ceil(Math.max(ax, bx));
  const y1 = Math.floor(Math.min(ay, by));
  const y2 = Math.ceil(Math.max(ay, by));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function moveRect(start: Rect, dx: number, dy: number): Rect {
  return {
    x: clamp(start.x + dx, 0, GRID_W - start.w),
    y: clamp(start.y + dy, 0, GRID_H - start.h),
    w: start.w,
    h: start.h,
  };
}

export function applyResize(start: Rect, edges: ResizeEdges, dx: number, dy: number): Rect {
  let { x, y, w, h } = start;
  if (edges.right) {
    w = clamp(start.w + dx, MIN_TILE, GRID_W - start.x);
  } else if (edges.left) {
    const right = start.x + start.w;
    x = clamp(start.x + dx, 0, right - MIN_TILE);
    w = right - x;
  }
  if (edges.bottom) {
    h = clamp(start.h + dy, MIN_TILE, GRID_H - start.y);
  } else if (edges.top) {
    const bottom = start.y + start.h;
    y = clamp(start.y + dy, 0, bottom - MIN_TILE);
    h = bottom - y;
  }
  return { x, y, w, h };
}

interface Candidate {
  value: number;
  guide: number | null;
}

function nearest(current: number, candidates: Candidate[], threshold: number): Candidate | null {
  let best: Candidate | null = null;
  let bestDiff = Infinity;
  for (const c of candidates) {
    const diff = Math.abs(c.value - current);
    if (diff <= threshold && diff < bestDiff) {
      best = c;
      bestDiff = diff;
    }
  }
  return best;
}

/** 移動中の矩形の始点（x または y）の候補 */
function moveCandidates(starts: number[], sizes: number[], size: number, limit: number): Candidate[] {
  const out: Candidate[] = [];
  starts.forEach((s, i) => {
    const e = s + sizes[i];
    out.push({ value: s, guide: s }, { value: e, guide: e }, { value: s - size, guide: s }, { value: e - size, guide: e });
  });
  out.push({ value: 0, guide: null }, { value: limit - size, guide: null });
  return out;
}

export function snapMove(r: Rect, others: Rect[], threshold: number = SNAP_UNITS): SnapResult {
  const guides: Guide[] = [];
  let { x, y } = r;
  const cx = nearest(r.x, moveCandidates(others.map((o) => o.x), others.map((o) => o.w), r.w, GRID_W), threshold);
  if (cx) {
    x = cx.value;
    if (visibleGuide(cx.guide, GRID_W)) guides.push({ axis: 'x', pos: cx.guide });
  }
  const cy = nearest(r.y, moveCandidates(others.map((o) => o.y), others.map((o) => o.h), r.h, GRID_H), threshold);
  if (cy) {
    y = cy.value;
    if (visibleGuide(cy.guide, GRID_H)) guides.push({ axis: 'y', pos: cy.guide });
  }
  return { rect: moveRect({ x, y, w: r.w, h: r.h }, 0, 0), guides };
}

/**
 * 1 つの軸について、動かしている辺を吸着させる。
 * start/size は矩形の始点と長さ、moveEnd が true なら終点側の辺を、false なら始点側の辺を動かしている。
 */
function snapEdge(
  start: number,
  size: number,
  moveEnd: boolean,
  oStarts: number[],
  oSizes: number[],
  threshold: number,
  limit: number,
): { start: number; size: number; guide: number | null } {
  const fixed = moveEnd ? start : start + size;
  const edge = moveEnd ? start + size : start;
  const candidates: Candidate[] = [];
  oStarts.forEach((s, i) => {
    const len = oSizes[i];
    candidates.push(
      { value: s, guide: s },
      { value: s + len, guide: s + len },
      { value: moveEnd ? fixed + len : fixed - len, guide: moveEnd ? fixed + len : fixed - len },
    );
  });
  candidates.push({ value: moveEnd ? limit : 0, guide: null });
  const valid = candidates.filter((c) => {
    const len = moveEnd ? c.value - fixed : fixed - c.value;
    return len >= MIN_TILE && c.value >= 0 && c.value <= limit;
  });
  const best = nearest(edge, valid, threshold);
  if (!best) return { start, size, guide: null };
  return moveEnd
    ? { start, size: best.value - fixed, guide: best.guide }
    : { start: best.value, size: fixed - best.value, guide: best.guide };
}

export function snapResize(r: Rect, edges: ResizeEdges, others: Rect[], threshold: number = SNAP_UNITS): SnapResult {
  const guides: Guide[] = [];
  let { x, y, w, h } = r;
  if (edges.left || edges.right) {
    const s = snapEdge(r.x, r.w, !!edges.right, others.map((o) => o.x), others.map((o) => o.w), threshold, GRID_W);
    x = s.start;
    w = s.size;
    if (visibleGuide(s.guide, GRID_W)) guides.push({ axis: 'x', pos: s.guide });
  }
  if (edges.top || edges.bottom) {
    const s = snapEdge(r.y, r.h, !!edges.bottom, others.map((o) => o.y), others.map((o) => o.h), threshold, GRID_H);
    y = s.start;
    h = s.size;
    if (visibleGuide(s.guide, GRID_H)) guides.push({ axis: 'y', pos: s.guide });
  }
  return { rect: { x, y, w, h }, guides };
}

export function matchSize(target: Tile, ref: Rect, mode: MatchMode, tiles: Tile[]): MatchResult {
  const rect: Rect = {
    x: target.x,
    y: target.y,
    w: mode === 'height' ? target.w : ref.w,
    h: mode === 'width' ? target.h : ref.h,
  };
  if (!inBounds(rect)) return { ok: false, reason: 'out-of-bounds' };
  if (!canPlace(rect, tiles, target.id)) return { ok: false, reason: 'overlap' };
  return { ok: true, rect };
}

export function findFreeSpot(w: number, h: number, tiles: Tile[], prefer?: Point): Rect | null {
  if (w > GRID_W || h > GRID_H) return null;
  if (prefer) {
    const r = moveRect({ x: Math.floor(prefer.x), y: Math.floor(prefer.y), w, h }, 0, 0);
    if (canPlace(r, tiles)) return r;
  }
  for (let y = 0; y <= GRID_H - h; y++) {
    for (let x = 0; x <= GRID_W - w; x++) {
      const r = { x, y, w, h };
      if (canPlace(r, tiles)) return r;
    }
  }
  return null;
}

/** 1x1 / 2x1 / 2x2 にする。左上を固定し、はみ出すなら内側へずらす。重なるなら変えない */
export function applyQuickSize(tile: Tile, size: QuickSize, tiles: Tile[]): MatchResult {
  const { w, h } = QUICK_SIZES[size];
  const rect: Rect = { x: Math.min(tile.x, GRID_W - w), y: Math.min(tile.y, GRID_H - h), w, h };
  if (!canPlace(rect, tiles, tile.id)) return { ok: false, reason: 'overlap' };
  return { ok: true, rect };
}

/** 今の大きさが 1x1 / 2x1 / 2x2 のどれかなら、その名前 */
export function quickSizeOf(r: Rect): QuickSize | null {
  for (const [name, s] of Object.entries(QUICK_SIZES) as Array<[QuickSize, { w: number; h: number }]>) {
    if (r.w === s.w && r.h === s.h) return name;
  }
  return null;
}

/** 「追加」で置く場所。上の行から左から順に、1x1 → 10 → 5 目盛りの正方形が入る最初の場所 */
export function findAddSpot(tiles: Tile[]): Rect | null {
  for (const s of [QUICK_SIZES['1x1'].w, 10, 5]) {
    const r = findFreeSpot(s, s, tiles);
    if (r) return r;
  }
  return null;
}

/** 内側の余白（.tile の padding、dockGeometry の TILE_INSET と同じ値） */
const INSET = 8;

/**
 * 見た目の最小の大きさ（CSS px）が入るのに必要な目盛り数。
 * 1 目盛り ux・uy（CSS px）と、内側の余白（左右・上下に 8px ずつ）から求める。
 */
export function minUnits(min: { width: number; height: number }, u: { ux: number; uy: number }): { w: number; h: number } {
  // 割り切れるときに小数の誤差で 1 目盛り多くならないよう、ほんの少し引いてから切り上げる
  const need = (px: number, unit: number) => Math.ceil((px + 2 * INSET) / unit - 1e-9);
  return { w: need(min.width, u.ux), h: need(min.height, u.uy) };
}

/**
 * グリッド id を、少なくとも w×h 目盛りの大きさにした置き場所。小さくはしない。
 * まず左上をそのままに右と下へ広げ、重なる・はみ出すなら、その大きさが入る空き場所のうち
 * 元の左上にいちばん近い所へ移す。どこにも入らなければ null。
 */
export function growToFit(tiles: Tile[], id: string, w: number, h: number): Rect | null {
  const tile = tiles.find((t) => t.id === id);
  if (!tile) return null;
  const W = Math.max(tile.w, w);
  const H = Math.max(tile.h, h);
  if (W > GRID_W || H > GRID_H) return null;
  const grown = { x: tile.x, y: tile.y, w: W, h: H };
  if (canPlace(grown, tiles, id)) return grown;
  let best: Rect | null = null;
  let bestD = Infinity;
  for (let y = 0; y <= GRID_H - H; y++) {
    for (let x = 0; x <= GRID_W - W; x++) {
      const d = (x - tile.x) ** 2 + (y - tile.y) ** 2;
      if (d >= bestD) continue;
      const r = { x, y, w: W, h: H };
      if (canPlace(r, tiles, id)) {
        best = r;
        bestD = d;
      }
    }
  }
  return best;
}
