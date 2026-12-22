import { GRID_PAD, GRID_W, HEADER_H, type Rect } from './types';
import type { Box } from './windowFit';

/** タイルの内側の余白（.tile の padding）。グリッド同士のすき間はこの 2 倍 */
export const TILE_INSET = 8;

/**
 * グリッドの見た目の枠を、画面の座標（DIP）で返す。
 * パネルの中身は縮小率 zoom で縮むので、CSS の値に zoom を掛けてから窓の位置を足す。
 */
export function dockRect(tile: Rect, win: Box, zoom: number): Box {
  const cssWidth = win.width / zoom;
  const unit = (cssWidth - 2 * GRID_PAD) / GRID_W;
  const left = GRID_PAD + tile.x * unit + TILE_INSET;
  const top = HEADER_H + GRID_PAD + tile.y * unit + TILE_INSET;
  return {
    x: Math.round(win.x + left * zoom),
    y: Math.round(win.y + top * zoom),
    width: Math.round((tile.w * unit - 2 * TILE_INSET) * zoom),
    height: Math.round((tile.h * unit - 2 * TILE_INSET) * zoom),
  };
}

/**
 * Windows 10/11 の窓には、ドラッグ用の見えない枠がある。見える枠（frame）を want に合わせるため、
 * 今の窓の矩形と見える枠の差を足した矩形を返す（SetWindowPos に渡す値）。
 */
export function placeForFrame(want: Box, windowRect: Box, frame: Box): Box {
  const left = frame.x - windowRect.x;
  const top = frame.y - windowRect.y;
  const right = windowRect.x + windowRect.width - (frame.x + frame.width);
  const bottom = windowRect.y + windowRect.height - (frame.y + frame.height);
  return { x: want.x - left, y: want.y - top, width: want.width + left + right, height: want.height + top + bottom };
}

/** アプリの最小の大きさのために、見える枠がグリッドより大きくなったか（tolerance px までは誤差とみなす） */
export function overflows(want: Box, frame: Box, tolerance = 2): boolean {
  return frame.width > want.width + tolerance || frame.height > want.height + tolerance;
}
