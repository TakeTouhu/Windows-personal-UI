import { FOOTER_H, GRID_H, GRID_PAD, GRID_W, HEADER_H, PANEL_MAX, PANEL_MIN, type Config, type Point } from './types';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** パネルの横幅から、ウィンドウの大きさ（CSS px）を決める。グリッドは横 4 : 縦 3 */
export function windowSize(width: number): { width: number; height: number } {
  const gridW = width - 2 * GRID_PAD;
  const gridH = Math.round((gridW * GRID_H) / GRID_W);
  return { width, height: HEADER_H + 2 * GRID_PAD + gridH + FOOTER_H };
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

/** ドラッグしている辺・角（Electron の will-resize の edge） */
export type ResizeEdge = 'bottom' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/** 高さ（CSS px）から、その高さになる横幅を逆算する */
const widthForHeight = (height: number) => ((height - HEADER_H - 2 * GRID_PAD - FOOTER_H) * GRID_W) / GRID_H + 2 * GRID_PAD;

/**
 * ドラッグ中の大きさを、グリッドが 4:3 のまま 720〜1600px・作業領域に収まるように直す。
 * 作業領域に等倍で入るなら縮小表示をやめる（zoom 1）。720px でも入らない画面では 720px を縮めて表示する。
 * 左・上の辺をドラッグしているときは、反対側の辺を動かさない。
 */
export function resizeToRatio(next: Box, edge: ResizeEdge, cur: Box, workArea: Box): { bounds: Box; panelSize: number; zoom: number } {
  const wanted = edge === 'bottom' ? widthForHeight(next.height) : next.width;
  let w = clamp(Math.round(wanted), PANEL_MIN, PANEL_MAX);
  while (w > PANEL_MIN && (w > workArea.width || windowSize(w).height > workArea.height)) w--;
  const size = windowSize(w);
  const zoom = Math.min(1, workArea.width / size.width, workArea.height / size.height);
  const width = Math.min(Math.round(size.width * zoom), workArea.width);
  const height = Math.min(Math.round(size.height * zoom), workArea.height);
  const x = edge.includes('left') ? cur.x + cur.width - width : cur.x;
  const y = edge.startsWith('top') ? cur.y + cur.height - height : cur.y;
  return { bounds: { x, y, width, height }, panelSize: w, zoom };
}

/** 画面側から来た設定を保存するとき、ウィンドウ位置は本体が記録した値を使う（画面側の値は古いことがある） */
export function keepMainPosition(fromRenderer: Config, main: Config): Config {
  return { ...fromRenderer, settings: { ...fromRenderer.settings, windowPosition: main.settings.windowPosition } };
}
