import { expect, test } from 'vitest';
import { dockRect, gridUnits, overflows, placeForFrame, TILE_INSET } from '../../src/shared/dockGeometry';

const win = { x: 100, y: 50, width: 960, height: 938 };

test('dockRect: グリッドの見た目の枠（内側 8px を除く）を画面の座標で返す', () => {
  // グリッド幅 920 → 1 目盛り 11.5px、20 目盛り = 230px
  expect(TILE_INSET).toBe(8);
  expect(dockRect({ x: 0, y: 0, w: 20, h: 20 }, win, 1)).toEqual({ x: 128, y: 246, width: 214, height: 214 });
  expect(dockRect({ x: 40, y: 20, w: 40, h: 20 }, win, 1)).toEqual({ x: 100 + 20 + 460 + 8, y: 50 + 168 + 20 + 230 + 8, width: 444, height: 214 });
});

test('dockRect: 縮小表示ではパネルの中身ごと縮む（窓の位置はそのまま足す）', () => {
  expect(dockRect({ x: 0, y: 0, w: 20, h: 20 }, { ...win, width: 480, height: 469 }, 0.5)).toEqual({ x: 114, y: 148, width: 107, height: 107 });
});

test('placeForFrame: 見えない枠のぶんを足して、見える枠を合わせる', () => {
  const windowRect = { x: 0, y: 0, width: 500, height: 400 };
  const frame = { x: 7, y: 0, width: 486, height: 393 };
  expect(placeForFrame({ x: 100, y: 100, width: 300, height: 200 }, windowRect, frame)).toEqual({ x: 93, y: 100, width: 314, height: 207 });
  // 見えない枠がなければそのまま
  expect(placeForFrame({ x: 10, y: 20, width: 30, height: 40 }, windowRect, windowRect)).toEqual({ x: 10, y: 20, width: 30, height: 40 });
});

test('overflows: 見える枠がグリッドより 3px 以上大きいとはみ出し', () => {
  const want = { x: 0, y: 0, width: 300, height: 200 };
  expect(overflows(want, { x: 0, y: 0, width: 302, height: 202 })).toBe(false);
  expect(overflows(want, { x: 0, y: 0, width: 303, height: 200 })).toBe(true);
  expect(overflows(want, { x: 0, y: 0, width: 300, height: 320 })).toBe(true);
});

test('gridUnits: 横と縦の 1 目盛りを別々に求める（グリッド 80×60）', () => {
  expect(gridUnits(960, 938)).toEqual({ ux: 11.5, uy: 11.5 });
  // 1640 → (1640-40)/80 = 20、 700 → (700-168-40-40)/60 ≈ 7.533
  const u = gridUnits(1640, 700);
  expect(u.ux).toBe(20);
  expect(u.uy).toBeCloseTo(452 / 60, 6);
});

test('dockRect: 横長のパネルでは、横と縦で別の目盛りになる', () => {
  const wide = { x: 0, y: 0, width: 1640, height: 700 };
  const uy = 452 / 60;
  expect(dockRect({ x: 10, y: 6, w: 20, h: 30 }, wide, 1)).toEqual({
    x: 20 + 200 + 8,
    y: Math.round(168 + 20 + 6 * uy + 8),
    width: 400 - 16,
    height: Math.round(30 * uy - 16),
  });
});
