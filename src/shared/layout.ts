import { GRID, MIN_TILE, SNAP_UNITS, type Point, type Rect, type Tile } from './types';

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
const visibleGuide = (pos: number | null): pos is number => pos !== null && pos > 0 && pos < GRID;

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function inBounds(r: Rect): boolean {
  const ints = [r.x, r.y, r.w, r.h].every(Number.isInteger);
  return ints && r.x >= 0 && r.y >= 0 && r.w >= MIN_TILE && r.h >= MIN_TILE && r.x + r.w <= GRID && r.y + r.h <= GRID;
}

export function canPlace(r: Rect, tiles: Tile[], ignoreId?: string): boolean {
  if (!inBounds(r)) return false;
  return tiles.every((t) => t.id === ignoreId || !overlaps(r, t));
}

export function rectFromPoints(a: Point, b: Point): Rect {
  const ax = clamp(a.x, 0, GRID);
  const bx = clamp(b.x, 0, GRID);
  const ay = clamp(a.y, 0, GRID);
  const by = clamp(b.y, 0, GRID);
  const x1 = Math.floor(Math.min(ax, bx));
  const x2 = Math.ceil(Math.max(ax, bx));
  const y1 = Math.floor(Math.min(ay, by));
  const y2 = Math.ceil(Math.max(ay, by));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function moveRect(start: Rect, dx: number, dy: number): Rect {
  return {
    x: clamp(start.x + dx, 0, GRID - start.w),
    y: clamp(start.y + dy, 0, GRID - start.h),
    w: start.w,
    h: start.h,
  };
}

export function applyResize(start: Rect, edges: ResizeEdges, dx: number, dy: number): Rect {
  let { x, y, w, h } = start;
  if (edges.right) {
    w = clamp(start.w + dx, MIN_TILE, GRID - start.x);
  } else if (edges.left) {
    const right = start.x + start.w;
    x = clamp(start.x + dx, 0, right - MIN_TILE);
    w = right - x;
  }
  if (edges.bottom) {
    h = clamp(start.h + dy, MIN_TILE, GRID - start.y);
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
function moveCandidates(starts: number[], sizes: number[], size: number): Candidate[] {
  const out: Candidate[] = [];
  starts.forEach((s, i) => {
    const e = s + sizes[i];
    out.push({ value: s, guide: s }, { value: e, guide: e }, { value: s - size, guide: s }, { value: e - size, guide: e });
  });
  out.push({ value: 0, guide: null }, { value: GRID - size, guide: null });
  return out;
}

export function snapMove(r: Rect, others: Rect[], threshold: number = SNAP_UNITS): SnapResult {
  const guides: Guide[] = [];
  let { x, y } = r;
  const cx = nearest(r.x, moveCandidates(others.map((o) => o.x), others.map((o) => o.w), r.w), threshold);
  if (cx) {
    x = cx.value;
    if (visibleGuide(cx.guide)) guides.push({ axis: 'x', pos: cx.guide });
  }
  const cy = nearest(r.y, moveCandidates(others.map((o) => o.y), others.map((o) => o.h), r.h), threshold);
  if (cy) {
    y = cy.value;
    if (visibleGuide(cy.guide)) guides.push({ axis: 'y', pos: cy.guide });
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
  candidates.push({ value: moveEnd ? GRID : 0, guide: null });
  const valid = candidates.filter((c) => {
    const len = moveEnd ? c.value - fixed : fixed - c.value;
    return len >= MIN_TILE && c.value >= 0 && c.value <= GRID;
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
    const s = snapEdge(r.x, r.w, !!edges.right, others.map((o) => o.x), others.map((o) => o.w), threshold);
    x = s.start;
    w = s.size;
    if (visibleGuide(s.guide)) guides.push({ axis: 'x', pos: s.guide });
  }
  if (edges.top || edges.bottom) {
    const s = snapEdge(r.y, r.h, !!edges.bottom, others.map((o) => o.y), others.map((o) => o.h), threshold);
    y = s.start;
    h = s.size;
    if (visibleGuide(s.guide)) guides.push({ axis: 'y', pos: s.guide });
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
  if (w > GRID || h > GRID) return null;
  if (prefer) {
    const r = moveRect({ x: Math.floor(prefer.x), y: Math.floor(prefer.y), w, h }, 0, 0);
    if (canPlace(r, tiles)) return r;
  }
  for (let y = 0; y <= GRID - h; y++) {
    for (let x = 0; x <= GRID - w; x++) {
      const r = { x, y, w, h };
      if (canPlace(r, tiles)) return r;
    }
  }
  return null;
}
