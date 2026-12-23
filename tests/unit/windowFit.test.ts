import { describe, expect, test } from 'vitest';
import { defaultConfig } from '../../src/shared/config';
import { keepMainOwned, placeWindow, resizeToRatio, windowSize } from '../../src/shared/windowFit';
import type { Config, Point, Tile } from '../../src/shared/types';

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
  test('新しいタイル・消したタイル・クリックで起動のタイルはそのまま', () => {
    const launchTile = tile({ id: 'l', display: undefined, dock: undefined, x: 20 });
    const r = keepMainOwned(cfg([tile({ id: 'n', x: 40 }), launchTile]), cfg([tile({ dock: { closed: true } })]));
    expect(r.tiles).toEqual([tile({ id: 'n', x: 40 }), launchTile]);
  });
});

describe('resizeToRatio: ドラッグ中もグリッドを 4:3 に保つ', () => {
  const BIG = { x: 0, y: 0, width: 4000, height: 3000 };
  const cur = { x: 500, y: 50, width: 960, height: 938 };
  const h = (w: number) => windowSize(w).height;

  test('右辺: 幅に合わせて高さを決め、左上は動かない', () => {
    expect(resizeToRatio({ ...cur, width: 1200 }, 'right', cur, BIG)).toEqual({ bounds: { x: 500, y: 50, width: 1200, height: h(1200) }, panelSize: 1200, zoom: 1 });
  });
  test('左辺は右端、左上の角は右下の角が動かない', () => {
    expect(resizeToRatio({ ...cur, x: 260, width: 1200 }, 'left', cur, BIG).bounds).toEqual({ x: 260, y: 50, width: 1200, height: h(1200) });
    const low = { ...cur, y: 500 };
    expect(resizeToRatio({ ...low, width: 1200 }, 'top-left', low, BIG).bounds).toEqual({ x: 500 + 960 - 1200, y: 500 + 938 - h(1200), width: 1200, height: h(1200) });
  });
  test('下辺: 高さから幅を逆算する', () => {
    expect(resizeToRatio({ ...cur, height: h(1000) }, 'bottom', cur, BIG).bounds).toEqual({ x: 500, y: 50, width: 1000, height: h(1000) });
  });
  test('横幅は 720〜1600 に収める', () => {
    expect(resizeToRatio({ ...cur, width: 600 }, 'right', cur, BIG).panelSize).toBe(720);
    expect(resizeToRatio({ ...cur, width: 2000 }, 'right', cur, BIG).panelSize).toBe(1600);
  });
  test('作業領域の高さを超えない最大の幅で止まる', () => {
    expect(resizeToRatio({ ...cur, width: 1200 }, 'right', cur, { x: 0, y: 0, width: 1920, height: 900 })).toEqual({ bounds: { x: 500, y: 0, width: 909, height: 900 }, panelSize: 909, zoom: 1 });
  });
  test('上辺: 高さから幅を逆算し、下端は動かさない', () => {
    expect(resizeToRatio({ ...cur, y: 50 - 100, height: h(1000) }, 'top', cur, BIG).bounds).toEqual({ x: 500, y: 50 + 938 - h(1000), width: 1000, height: h(1000) });
  });
  test('大きくした結果、作業領域の下や右にはみ出すなら、内側へ寄せる', () => {
    const wa = { x: 0, y: 0, width: 1920, height: 1040 };
    const r = resizeToRatio({ ...cur, x: 600, y: 100, width: 1096 }, 'right', { ...cur, x: 600, y: 100 }, wa).bounds;
    expect(r.y + r.height).toBeLessThanOrEqual(1040);
    expect(r.x + r.width).toBeLessThanOrEqual(1920);
    expect(r.x).toBe(600);
    const l = resizeToRatio({ ...cur, x: 1500, y: 0, width: 1000 }, 'right', { ...cur, x: 1500, y: 0 }, { x: 0, y: 0, width: 1920, height: 2000 }).bounds;
    expect(l.x + l.width).toBe(1920);
  });
  test('縮小表示していても、作業領域に収まる大きさなら等倍に戻す', () => {
    const small = { ...cur, width: 768, height: 750 };
    expect(resizeToRatio({ ...small, width: 800 }, 'right', small, BIG)).toEqual({ bounds: { x: 500, y: 50, width: 800, height: h(800) }, panelSize: 800, zoom: 1 });
  });
  test('720 でも入らない小さい画面では、720 を縮めて表示する', () => {
    const wa = { x: 0, y: 0, width: 1366, height: 728 };
    const r = resizeToRatio({ ...cur, width: 1000 }, 'right', cur, wa);
    expect(r.panelSize).toBe(720);
    expect(r.zoom).toBeCloseTo(728 / h(720));
    expect(r.bounds.height).toBe(728);
  });
});
