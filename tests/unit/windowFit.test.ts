import { describe, expect, test } from 'vitest';
import { defaultConfig } from '../../src/shared/config';
import { keepMainOwned, legacyHeight, placeWindow } from '../../src/shared/windowFit';
import type { Config, Point, Tile } from '../../src/shared/types';

const FULL_HD = { x: 0, y: 0, width: 1920, height: 1032 };
const WA_150 = { x: 0, y: 0, width: 1280, height: 680 }; // 1080p を 150% 表示
const LAPTOP = { x: 0, y: 0, width: 1366, height: 728 };
const LEFT = { x: -1920, y: 0, width: 1920, height: 1040 };

test('legacyHeight: 以前の版の 4:3 の高さ（960 → グリッド 920×690、高さ 168+40+690+40）', () => {
  expect(legacyHeight(960)).toBe(938);
  expect(legacyHeight(720)).toBe(758);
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
  const size = { width: 1600, height: legacyHeight(1600) };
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

test('keepMainOwned: 画面側の古い位置で上書きしない', () => {
  const main: Config = { ...defaultConfig(), settings: { ...defaultConfig().settings, windowPosition: { x: 500, y: 20 } as Point } };
  const fromRenderer: Config = { ...defaultConfig(), settings: { ...defaultConfig().settings, windowPosition: { x: 1, y: 1 }, launchAtLogin: true } };
  expect(keepMainOwned(fromRenderer, main).settings).toEqual({ ...fromRenderer.settings, windowPosition: { x: 500, y: 20 } });
});

describe('keepMainOwned: 「閉じられています」は本体の値を使う', () => {
  const calc = { kind: 'system' as const, presetId: 'calc' };
  const tile = (over: object = {}): Tile => ({ id: 'c', x: 0, y: 0, w: 20, h: 20, label: '電卓', trigger: 'double', hotkey: null, target: calc, display: 'dock', dock: {}, ...over });
  const cfg = (tiles: Tile[]): Config => ({ ...defaultConfig(), tiles });

  test('本体で閉じた印が付いていれば、画面側の古いタイルにも付ける', () => {
    const r = keepMainOwned(cfg([tile({ label: '計算' })]), cfg([tile({ dock: { closed: true } })]));
    expect(r.tiles).toEqual([tile({ label: '計算', dock: { closed: true } })]);
  });
  test('本体で「開く」を押して外した印は、画面側に残っていても外す', () => {
    expect(keepMainOwned(cfg([tile({ dock: { closed: true } })]), cfg([tile()])).tiles[0].dock).toEqual({});
  });
  test('登録先や使う窓を変えたら、閉じた印は外す', () => {
    const main = cfg([tile({ dock: { closed: true } })]);
    expect(keepMainOwned(cfg([tile({ target: { kind: 'system', presetId: 'notepad' }, dock: { closed: true } })]), main).tiles[0].dock).toEqual({});
    expect(keepMainOwned(cfg([tile({ dock: { window: 'メモ' } })]), main).tiles[0].dock).toEqual({ window: 'メモ' });
  });
  test('アプリの最小の大きさ（dock.min）も本体の値にする。登録先や使う窓を変えたら外す', () => {
    const main = cfg([tile({ dock: { window: '電卓', min: { width: 306, height: 493 } } })]);
    const stale = cfg([tile({ dock: { window: '電卓' } })]);
    expect(keepMainOwned(stale, main).tiles[0].dock).toEqual({ window: '電卓', min: { width: 306, height: 493 } });
    const changed = cfg([tile({ dock: { window: '別のメモ' } })]);
    expect(keepMainOwned(changed, main).tiles[0].dock).toEqual({ window: '別のメモ' });
  });

  test('新しいタイル・消したタイル・クリックで起動のタイルはそのまま', () => {
    const launchTile = tile({ id: 'l', display: undefined, dock: undefined, x: 20 });
    const r = keepMainOwned(cfg([tile({ id: 'n', x: 40 }), launchTile]), cfg([tile({ dock: { closed: true } })]));
    expect(r.tiles).toEqual([tile({ id: 'n', x: 40 }), launchTile]);
  });
});

