import { describe, expect, test } from 'vitest';
import type { Tile } from '../../src/shared/types';
import {
  growToFit,
  minUnits,
  applyQuickSize,
  applyResize,
  canPlace,
  findAddSpot,
  findFreeSpot,
  inBounds,
  matchSize,
  moveRect,
  overlaps,
  quickSizeOf,
  rectFromPoints,
  snapMove,
  snapResize,
} from '../../src/shared/layout';

function t(p: Partial<Tile> & { id: string }): Tile {
  return {
    x: 0, y: 0, w: 10, h: 10,
    label: 'x', trigger: 'double', hotkey: null, target: null,
    ...p,
  };
}

describe('layout', () => {
  test('overlaps: touching edges do not overlap', () => {
    expect(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 })).toBe(false);
    expect(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 5, h: 5 })).toBe(true);
  });

  test('inBounds: integer, >= MIN_TILE, x は 80、y は 60 まで', () => {
    expect(inBounds({ x: 60, y: 0, w: 20, h: 20 })).toBe(true);
    expect(inBounds({ x: 61, y: 0, w: 20, h: 20 })).toBe(false);
    expect(inBounds({ x: 0, y: 41, w: 20, h: 20 })).toBe(false);
    expect(inBounds({ x: 0, y: 0, w: 2, h: 10 })).toBe(false);
    expect(inBounds({ x: 0.5, y: 0, w: 10, h: 10 })).toBe(false);
  });

  test('canPlace ignores the tile being moved', () => {
    const tiles = [t({ id: 'a', x: 0, y: 0, w: 10, h: 10 })];
    expect(canPlace({ x: 5, y: 0, w: 10, h: 10 }, tiles)).toBe(false);
    expect(canPlace({ x: 5, y: 0, w: 10, h: 10 }, tiles, 'a')).toBe(true);
  });

  test('rectFromPoints floors the min corner, ceils the max corner, any drag direction', () => {
    expect(rectFromPoints({ x: 22, y: 20 }, { x: 10, y: 10 })).toEqual({ x: 10, y: 10, w: 12, h: 10 });
    expect(rectFromPoints({ x: 5.4, y: 2.2 }, { x: 1.1, y: 8.9 })).toEqual({ x: 1, y: 2, w: 5, h: 7 });
    expect(rectFromPoints({ x: -5, y: 58 }, { x: 3, y: 70 })).toEqual({ x: 0, y: 58, w: 3, h: 2 });
  });

  test('moveRect keeps size and clamps into the panel', () => {
    expect(moveRect({ x: 75, y: 55, w: 10, h: 10 }, 0, 0)).toEqual({ x: 70, y: 50, w: 10, h: 10 });
    expect(moveRect({ x: 5, y: 5, w: 10, h: 10 }, -9, 3)).toEqual({ x: 0, y: 8, w: 10, h: 10 });
  });

  test('applyResize moves only the grabbed edges and keeps MIN_TILE', () => {
    expect(applyResize({ x: 10, y: 10, w: 5, h: 5 }, { left: true }, -3, 0)).toEqual({ x: 7, y: 10, w: 8, h: 5 });
    expect(applyResize({ x: 10, y: 10, w: 5, h: 5 }, { right: true }, -10, 0)).toEqual({ x: 10, y: 10, w: 3, h: 5 });
    expect(applyResize({ x: 10, y: 10, w: 5, h: 5 }, { bottom: true }, 0, 100)).toEqual({ x: 10, y: 10, w: 5, h: 50 });
  });

  test('snapMove aligns to a neighbour edge within threshold and reports a guide', () => {
    const r = snapMove({ x: 31, y: 5, w: 8, h: 8 }, [{ x: 20, y: 20, w: 10, h: 10 }], 2);
    expect(r.rect).toEqual({ x: 30, y: 5, w: 8, h: 8 });
    expect(r.guides).toEqual([{ axis: 'x', pos: 30 }]);
  });

  test('snapMove snaps to panel edges', () => {
    expect(snapMove({ x: 1, y: 58 - 10, w: 10, h: 10 }, [], 2).rect).toEqual({ x: 0, y: 50, w: 10, h: 10 });
  });

  test('snapResize matches a neighbour width', () => {
    const r = snapResize({ x: 0, y: 0, w: 14, h: 10 }, { right: true }, [{ x: 30, y: 20, w: 15, h: 10 }], 2);
    expect(r.rect.w).toBe(15);
    expect(r.guides).toContainEqual({ axis: 'x', pos: 15 });
  });

  test('matchSize keeps top-left and refuses overlap / out of bounds', () => {
    const a = t({ id: 'a', x: 0, y: 0, w: 5, h: 5 });
    expect(matchSize(a, { x: 0, y: 20, w: 10, h: 8 }, 'both', [a])).toEqual({ ok: true, rect: { x: 0, y: 0, w: 10, h: 8 } });
    expect(matchSize(a, { x: 0, y: 20, w: 10, h: 8 }, 'width', [a])).toEqual({ ok: true, rect: { x: 0, y: 0, w: 10, h: 5 } });
    expect(matchSize(a, { x: 0, y: 20, w: 10, h: 8 }, 'both', [a, t({ id: 'b', x: 6, y: 0, w: 5, h: 5 })])).toEqual({ ok: false, reason: 'overlap' });
    expect(matchSize(t({ id: 'c', x: 75, y: 0, w: 5, h: 5 }), { x: 0, y: 0, w: 10, h: 10 }, 'both', [])).toEqual({ ok: false, reason: 'out-of-bounds' });
    expect(matchSize(t({ id: 'd', x: 0, y: 55, w: 5, h: 5 }), { x: 0, y: 0, w: 10, h: 10 }, 'both', [])).toEqual({ ok: false, reason: 'out-of-bounds' });
  });

  test('findFreeSpot prefers the given point, else scans rows top-left first', () => {
    const tiles = [t({ id: 'a', x: 0, y: 0, w: 10, h: 10 })];
    expect(findFreeSpot(6, 6, tiles, { x: 30, y: 30 })).toEqual({ x: 30, y: 30, w: 6, h: 6 });
    expect(findFreeSpot(6, 6, tiles, { x: 2, y: 2 })).toEqual({ x: 10, y: 0, w: 6, h: 6 });
    expect(findFreeSpot(81, 6, tiles)).toBeNull();
    expect(findFreeSpot(6, 61, tiles)).toBeNull();
  });
});

test('snapMove does not report guides lying on the panel border', () => {
  const r = snapMove({ x: 11, y: 0, w: 10, h: 10 }, [{ x: 0, y: 0, w: 10, h: 10 }], 2);
  expect(r.rect).toEqual({ x: 10, y: 0, w: 10, h: 10 });
  expect(r.guides).toEqual([{ axis: 'x', pos: 10 }]);

});

describe('すぐ選べるサイズと追加の場所', () => {
    const tile = (id: string, x: number, y: number, w: number, h: number) => t({ id, x, y, w, h });
    /** 80×60 を step 刻みのグリッドで埋め、hole の範囲だけ空ける */
    const fillExcept = (step: number, hole: { x: number; y: number; w: number; h: number }) => {
      const out: Tile[] = [];
      for (let y = 0; y < 60; y += step)
        for (let x = 0; x < 80; x += step) {
          const r = { x, y, w: step, h: step };
          if (!overlaps(r, hole)) out.push(tile(`f${x}-${y}`, x, y, step, step));
        }
      return out;
    };

    test('applyQuickSize: 左上を固定して 2x2 にする', () => {
      const a = tile('a', 10, 10, 5, 5);
      expect(applyQuickSize(a, '2x2', [a])).toEqual({ ok: true, rect: { x: 10, y: 10, w: 40, h: 40 } });
    });
    test('applyQuickSize: はみ出すときは内側へずらす', () => {
      const a = tile('a', 70, 50, 5, 5);
      expect(applyQuickSize(a, '2x1', [a])).toEqual({ ok: true, rect: { x: 40, y: 40, w: 40, h: 20 } });
    });
    test('applyQuickSize: 重なるなら変えない', () => {
      const a = tile('a', 0, 0, 5, 5);
      const b = tile('b', 25, 0, 5, 5);
      expect(applyQuickSize(a, '2x1', [a, b])).toEqual({ ok: false, reason: 'overlap' });
    });
    test('findAddSpot: 上の行から左から順に 1x1 の入る場所', () => {
      expect(findAddSpot([tile('a', 0, 0, 20, 20)])).toEqual({ x: 20, y: 0, w: 20, h: 20 });
    });
    test('findAddSpot: 1x1 が入らなければ 10, 5 と小さくして探す / どこにも入らなければ null', () => {
      expect(findAddSpot(fillExcept(10, { x: 70, y: 50, w: 10, h: 10 }))).toEqual({ x: 70, y: 50, w: 10, h: 10 });
      expect(findAddSpot(fillExcept(5, { x: 75, y: 55, w: 5, h: 5 }))).toEqual({ x: 75, y: 55, w: 5, h: 5 });
      expect(findAddSpot([tile('all', 0, 0, 80, 60)])).toBeNull();
    });
    test('quickSizeOf: 20×20 は 1x1、それ以外の大きさは null', () => {
      expect(quickSizeOf({ x: 3, y: 3, w: 20, h: 20 })).toBe('1x1');
      expect(quickSizeOf({ x: 3, y: 3, w: 40, h: 20 })).toBe('2x1');
      expect(quickSizeOf({ x: 0, y: 0, w: 40, h: 40 })).toBe('2x2');
      expect(quickSizeOf({ x: 0, y: 0, w: 21, h: 20 })).toBeNull();
    });
    test('右側（x 60〜80）にもグリッドを動かせる', () => {
      expect(moveRect({ x: 0, y: 0, w: 20, h: 20 }, 100, 100)).toEqual({ x: 60, y: 40, w: 20, h: 20 });
    });
  });

describe('アプリの大きさまでグリッドを広げる', () => {
  const t = (id: string, x: number, y: number, w: number, h: number) => ({ id, x, y, w, h, label: id, trigger: 'double' as const, hotkey: null, target: null });

  test('minUnits: 見た目の最小の大きさ（内側の余白 8px を足す）が入る目盛り数', () => {
    expect(minUnits({ width: 300, height: 500 }, { ux: 11.5, uy: 11.5 })).toEqual({ w: 28, h: 45 });
    expect(minUnits({ width: 184, height: 184 }, { ux: 10, uy: 10 })).toEqual({ w: 20, h: 20 });
  });

  test('growToFit: まず左上をそのままに右と下へ広げる', () => {
    expect(growToFit([t('a', 0, 0, 20, 20)], 'a', 28, 45)).toEqual({ x: 0, y: 0, w: 28, h: 45 });
  });

  test('growToFit: 小さくはしない（足りている向きはそのまま）', () => {
    expect(growToFit([t('a', 0, 0, 40, 20)], 'a', 28, 45)).toEqual({ x: 0, y: 0, w: 40, h: 45 });
    expect(growToFit([t('a', 5, 5, 40, 50)], 'a', 28, 45)).toEqual({ x: 5, y: 5, w: 40, h: 50 });
  });

  test('growToFit: 隣に重なるなら、同じ大きさの入る空き場所のうち元の左上にいちばん近い所へ移す', () => {
    const tiles = [t('a', 0, 0, 20, 20), t('b', 25, 0, 10, 10)];
    expect(growToFit(tiles, 'a', 28, 45)).toEqual({ x: 0, y: 10, w: 28, h: 45 });
  });

  test('growToFit: パネルの右端・下端からはみ出すなら、内側の空き場所へ', () => {
    expect(growToFit([t('a', 70, 50, 10, 10)], 'a', 28, 45)).toEqual({ x: 52, y: 15, w: 28, h: 45 });
  });

  test('growToFit: どこにも入らなければ null', () => {
    const tiles = [t('a', 0, 0, 20, 20), t('b', 20, 0, 60, 60), t('c', 0, 20, 20, 40)];
    expect(growToFit(tiles, 'a', 28, 45)).toBeNull();
    expect(growToFit([t('a', 0, 0, 20, 20)], 'a', 81, 10)).toBeNull();
  });
});
