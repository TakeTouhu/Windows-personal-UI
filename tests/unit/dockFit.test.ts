import { describe, expect, test } from 'vitest';
import { fitDockTiles } from '../../src/main/dockFit';
import { defaultConfig } from '../../src/shared/config';
import type { Config, Tile } from '../../src/shared/types';
import { keepMainOwned } from '../../src/shared/windowFit';

const calc = { kind: 'system' as const, presetId: 'calc' };
/** 最小 306×493（CSS px）の電卓を、20×20 のグリッドに貼り付ける設定 */
const dockTile = (over: Partial<Tile> = {}): Tile => ({
  id: 'c', x: 0, y: 0, w: 20, h: 20, label: '電卓', trigger: 'double', hotkey: null, target: calc, display: 'dock', dock: { min: { width: 306, height: 493 } }, ...over,
});
const other = (id: string, x: number, y: number, w: number, h: number): Tile => ({ id, x, y, w, h, label: id, trigger: 'double', hotkey: null, target: null });
const cfg = (tiles: Tile[]): Config => ({ ...defaultConfig(), tiles });
const PANEL = { width: 960, height: 938 };
const Z1 = 1;

describe('fitDockTiles: 貼り付けるアプリが入る大きさまでグリッドを広げる', () => {
  test('最小の大きさより小さいグリッドを広げる（960×938 のパネルで 28×45 目盛り）', () => {
    const r = fitDockTiles(cfg([dockTile()]), PANEL, Z1);
    expect(r.changed).toBe(true);
    expect(r.config.tiles[0]).toMatchObject({ x: 0, y: 0, w: 28, h: 45, dock: { min: { width: 306, height: 493 } } });
  });

  test('画面が古い（小さいままの・最小の大きさのない）配置を保存しても、本体の値で広げ直す', () => {
    const main = cfg([dockTile({ w: 28, h: 45 })]);
    const stale = cfg([dockTile({ dock: {} })]);
    const r = fitDockTiles(keepMainOwned(stale, main), PANEL, Z1);
    expect(r.config.tiles[0]).toMatchObject({ w: 28, h: 45, dock: { min: { width: 306, height: 493 } } });
  });

  test('パネルを小さくして目盛りが細かくなったら、さらに広げる', () => {
    const r = fitDockTiles(cfg([dockTile({ w: 28, h: 45 })]), { width: 760, height: 938 }, Z1);
    expect(r.changed).toBe(true);
    expect(r.config.tiles[0]).toMatchObject({ w: 36, h: 45 });
  });

  test('縮小表示のパネルでは、最小の大きさ（DIP）が CSS px では大きくなるので、その分広げる', () => {
    // zoom 0.5 → 612×986 CSS px → 目盛り 11.5px で 55×87 は高さ 60 を超えるので入らない。zoom 0.8 → 383×617 → 35×55
    expect(fitDockTiles(cfg([dockTile()]), PANEL, 0.5).changed).toBe(false);
    expect(fitDockTiles(cfg([dockTile()]), PANEL, 0.8).config.tiles[0]).toMatchObject({ w: 35, h: 55 });
  });

  test('入る場所がなければ変えない（パネルの上では「入りきりません」になる）', () => {
    const tiles = [dockTile(), other('b', 20, 0, 60, 60), other('d', 0, 20, 20, 40)];
    const r = fitDockTiles(cfg(tiles), PANEL, Z1);
    expect(r.changed).toBe(false);
    expect(r.config.tiles).toEqual(tiles);
  });

  test('足りているグリッド・最小の大きさのないグリッド・クリックで起動のグリッドはそのまま', () => {
    const tiles = [dockTile({ w: 30, h: 50 }), dockTile({ id: 'n', x: 40, dock: {} }), other('b', 40, 30, 10, 10)];
    const r = fitDockTiles(cfg(tiles), PANEL, Z1);
    expect(r.changed).toBe(false);
    expect(r.config).toEqual(cfg(tiles));
  });
});
