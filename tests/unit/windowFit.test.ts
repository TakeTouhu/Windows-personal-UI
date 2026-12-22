import { expect, test } from 'vitest';
import { defaultConfig } from '../../src/shared/config';
import { keepMainPosition, placeWindow, windowSize } from '../../src/shared/windowFit';
import type { Config, Point } from '../../src/shared/types';

const FULL_HD = { x: 0, y: 0, width: 1920, height: 1032 };
const WA_150 = { x: 0, y: 0, width: 1280, height: 680 }; // 1080p を 150% 表示
const LAPTOP = { x: 0, y: 0, width: 1366, height: 728 };
const LEFT = { x: -1920, y: 0, width: 1920, height: 1040 };

test('windowSize: 960 → グリッド 920×690、高さ 168+40+690+40', () => {
  expect(windowSize(960)).toEqual({ width: 960, height: 938 });
  expect(windowSize(720)).toEqual({ width: 720, height: 758 });
});

test('placeWindow: 保存位置が作業領域内ならそこ、縮小なし', () => {
  expect(placeWindow({ width: 960, height: 938 }, { x: 100, y: 50 }, [FULL_HD], FULL_HD)).toEqual({
    bounds: { x: 100, y: 50, width: 960, height: 938 },
    zoom: 1,
  });
});

test('placeWindow: 左のモニターの保存位置（負の座標）もそのまま使う', () => {
  expect(placeWindow({ width: 960, height: 938 }, { x: -1500, y: 40 }, [FULL_HD, LEFT], FULL_HD).bounds).toEqual({ x: -1500, y: 40, width: 960, height: 938 });
});

test('placeWindow: 保存位置がどの画面にも入らなければ fallback の中央', () => {
  expect(placeWindow({ width: 960, height: 938 }, { x: 3000, y: 0 }, [FULL_HD], FULL_HD)).toEqual({
    bounds: { x: 480, y: 47, width: 960, height: 938 },
    zoom: 1,
  });
  expect(placeWindow({ width: 960, height: 938 }, null, [FULL_HD], FULL_HD).bounds).toEqual({ x: 480, y: 47, width: 960, height: 938 });
});

test('placeWindow: 1280×680 の作業領域では全体を縮小して収める', () => {
  const r = placeWindow({ width: 960, height: 938 }, null, [WA_150], WA_150);
  expect(r.zoom).toBeCloseTo(680 / 938, 3);
  expect(r.bounds.height).toBeLessThanOrEqual(680);
  expect(r.bounds.width).toBeLessThanOrEqual(1280);
  expect(r.bounds.y).toBeGreaterThanOrEqual(0);
});

test('placeWindow: 1366×728 でも最大の 1600 幅が入る', () => {
  const size = windowSize(1600);
  const r = placeWindow(size, null, [LAPTOP], LAPTOP);
  expect(r.bounds.width).toBeLessThanOrEqual(1366);
  expect(r.bounds.height).toBeLessThanOrEqual(728);
  expect(r.bounds.x).toBeGreaterThanOrEqual(0);
});

test('placeWindow: 一部だけはみ出す保存位置は内側へ寄せる', () => {
  expect(placeWindow({ width: 960, height: 938 }, { x: 1500, y: 500 }, [FULL_HD], FULL_HD).bounds).toEqual({ x: 960, y: 94, width: 960, height: 938 });
});

const withPos = (p: Point | null, settings: Partial<Config['settings']> = {}): Config => {
  const c = defaultConfig();
  return { ...c, settings: { ...c.settings, ...settings, windowPosition: p } };
};

test('keepMainPosition: 画面側の古い位置で上書きしない', () => {
  const main = withPos({ x: 500, y: 20 });
  const fromRenderer = withPos({ x: 0, y: 0 }, { panelSize: 1000 });
  expect(keepMainPosition(fromRenderer, main).settings).toEqual({ ...fromRenderer.settings, windowPosition: { x: 500, y: 20 } });
  expect(keepMainPosition(fromRenderer, main).tiles).toBe(fromRenderer.tiles);
});
