import { expect, test } from 'vitest';
import { defaultConfig, parseConfig } from '../../src/shared/config';
import { DEFAULT_SETTINGS } from '../../src/shared/types';
import { isLaunchableUrl } from '../../src/shared/url';

test('isLaunchableUrl', () => {
  for (const u of ['https://example.com', 'http://a.b', 'ms-settings:display', 'mailto:a@b.c']) expect(isLaunchableUrl(u)).toBe(true);
  for (const u of ['javascript:alert(1)', 'data:text/html,x', 'file:///C:/x', 'vbscript:x', 'example.com', '']) expect(isLaunchableUrl(u)).toBe(false);
});

test('default config round-trips with five sample tiles', () => {
  const r = parseConfig(JSON.parse(JSON.stringify(defaultConfig())));
  expect(r).toEqual({ ok: true, config: defaultConfig(), dropped: 0, repaired: 0 });
  expect(defaultConfig().tiles).toHaveLength(5);
});

test('rejects non-object and unsupported version', () => {
  expect(parseConfig(42)).toEqual({ ok: false, error: '設定の形式が正しくありません' });
  expect(parseConfig({ version: 2, settings: {}, tiles: [] })).toEqual({ ok: false, error: '対応していないバージョンです（2）' });
});

test('repairs settings field by field', () => {
  const r = parseConfig({ version: 1, settings: { panelSize: 5000, alwaysOnTop: 'yes', panelHotkey: 'Control+Alt+P' }, tiles: [] });
  expect(r.ok && r.config.settings).toEqual({ ...DEFAULT_SETTINGS, panelSize: 2560, panelHeight: 1600, panelHotkey: 'Control+Alt+P' });
});

test('drops structurally invalid or overlapping tiles, repairs soft fields', () => {
  const base = { label: 'x', trigger: 'double', hotkey: null, target: null };
  const r = parseConfig({
    version: 1,
    settings: {},
    tiles: [
      { ...base, id: 'a', x: 0, y: 0, w: 10, h: 10, trigger: 'triple' },
      { ...base, id: 'b', x: 5, y: 5, w: 10, h: 10 },
      { ...base, id: 'c', x: 0, y: 20, w: 1, h: 10 },
      { ...base, id: 'a', x: 30, y: 30, w: 5, h: 5 },
      { ...base, id: 'd', x: 20, y: 0, w: 5, h: 5, target: { kind: 'system', presetId: 'nope' } },
    ],
  });
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  expect(r.dropped).toBe(3);
  expect(r.config.tiles.map((t) => t.id)).toEqual(['a', 'd']);
  expect(r.config.tiles[0].trigger).toBe('double');
  expect(r.config.tiles[1].target).toBeNull();
});

test('hotkeys the recorder could not produce are removed and counted as repairs', () => {
  const tile = (id: string, x: number, hotkey: string) => ({ id, x, y: 0, w: 10, h: 10, hotkey });
  const r = parseConfig({
    version: 1,
    settings: { panelHotkey: 'A' },
    tiles: [tile('a', 0, 'A'), tile('b', 10, 'shift+b'), tile('c', 20, 'ctrl+alt+k'), tile('d', 30, 'F5'), tile('e', 40, 'Control+Alt+NoSuchKey')],
  });
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  expect(r.config.settings.panelHotkey).toBe('Control+Alt+Space');
  expect(r.config.tiles.map((t) => t.hotkey)).toEqual([null, null, 'Control+Alt+K', 'F5', null]);
  expect(r.repaired).toBe(4);
  expect(r.dropped).toBe(0);
});

test('a target that cannot be used is removed and counted; an empty one is not a repair', () => {
  const r = parseConfig({
    version: 1,
    tiles: [
      { id: 'a', x: 0, y: 0, w: 10, h: 10, target: { kind: 'system', presetId: 'nope' } },
      { id: 'b', x: 10, y: 0, w: 10, h: 10, target: null },
      { id: 'c', x: 20, y: 0, w: 10, h: 10, target: { kind: 'url', url: 'javascript:alert(1)' } },
    ],
  });
  expect(r.ok && r.repaired).toBe(2);
  expect(r.ok && r.config.tiles.map((t) => t.target)).toEqual([null, null, null]);
});

test('a clean config needs no repairs', () => {
  const r = parseConfig(defaultConfig());
  expect(r.ok && r.repaired).toBe(0);
});

const settingsOf = (partial: Record<string, unknown>) => {
  const r = parseConfig({ version: 1, settings: partial, tiles: [] });
  if (!r.ok) throw new Error(r.error);
  return r.config.settings;
};

test('以前の版の設定はそのまま読め、廃止した項目は修理に数えない', () => {
  const legacy = {
    version: 1,
    settings: { panelHotkey: 'Control+Alt+Space', panelSize: 600, hideOnBlur: true, hideAfterLaunch: false, launchAtLogin: true },
    tiles: [{ id: 'a', x: 2, y: 2, w: 18, h: 18, label: '設定', color: 'blue', trigger: 'double', hotkey: null, target: { kind: 'system', presetId: 'settings-home' } }],
  };
  const r = parseConfig(legacy);
  expect(r).toMatchObject({ ok: true, dropped: 0, repaired: 0 });
  if (!r.ok) return;
  expect(r.config.tiles[0]).toEqual({ id: 'a', x: 2, y: 2, w: 18, h: 18, label: '設定', trigger: 'double', hotkey: null, target: { kind: 'system', presetId: 'settings-home' } });
  expect(r.config.settings).toEqual({ panelHotkey: 'Control+Alt+Space', panelSize: 720, panelHeight: 758, alwaysOnTop: false, launchAtLogin: true, windowPosition: null });
});

test('右側（x が 60 以上）に置いたグリッドも有効', () => {
  const r = parseConfig({ version: 1, settings: {}, tiles: [{ id: 'r', x: 60, y: 40, w: 20, h: 20, label: 'r', trigger: 'double', hotkey: null, target: null }] });
  expect(r).toMatchObject({ ok: true, dropped: 0 });
});

test('windowPosition は有限の数 2 つのときだけ使う（負の座標は左のモニター）', () => {
  expect(settingsOf({ windowPosition: { x: -1200, y: 40 } }).windowPosition).toEqual({ x: -1200, y: 40 });
  expect(settingsOf({ windowPosition: { x: 'a', y: 1 } }).windowPosition).toBeNull();
  expect(settingsOf({ windowPosition: { x: Infinity, y: 1 } }).windowPosition).toBeNull();
  expect(settingsOf({ windowPosition: [1, 2] }).windowPosition).toBeNull();
});

test('alwaysOnTop は真偽値だけ、既定はオフ', () => {
  expect(settingsOf({ alwaysOnTop: 'yes' }).alwaysOnTop).toBe(false);
  expect(settingsOf({ alwaysOnTop: true }).alwaysOnTop).toBe(true);
  expect(DEFAULT_SETTINGS.alwaysOnTop).toBe(false);
});

test('既定のパネルは 960×938、横幅は 720 以上', () => {
  expect(DEFAULT_SETTINGS.panelSize).toBe(960);
  expect(DEFAULT_SETTINGS.panelHeight).toBe(938);
  expect(settingsOf({ panelSize: 100 }).panelSize).toBe(720);
});

test('最初のサンプルは 1x1 の 5 つ', () => {
  expect(defaultConfig().tiles.map((t) => [t.x, t.y, t.w, t.h])).toEqual([
    [0, 0, 20, 20], [20, 0, 20, 20], [40, 0, 20, 20], [0, 20, 20, 20], [20, 20, 20, 20],
  ]);
});

const calcTile = { id: 'c', x: 0, y: 0, w: 20, h: 20, label: '電卓', trigger: 'double', hotkey: null, target: { kind: 'system', presetId: 'calc' } };
const parse1 = (t: object) => parseConfig({ version: 1, settings: {}, tiles: [t] });

test('表示のしかた: 以前のタイル（display なし）はそのまま、直した件数 0', () => {
  const r = parse1(calcTile);
  expect(r.ok && r.config.tiles[0].display).toBeUndefined();
  expect(r.ok && r.repaired).toBe(0);
});

test('表示のしかた: パネル上に表示はそのまま残る', () => {
  const r = parse1({ ...calcTile, display: 'dock', dock: { window: 'メモ', closed: true } });
  expect(r.ok && r.config.tiles[0]).toMatchObject({ display: 'dock', dock: { window: 'メモ', closed: true } });
  expect(r.ok && r.repaired).toBe(0);
});

test('表示のしかた: 貼り付けられない登録先の dock は外して直す', () => {
  const r = parse1({ ...calcTile, target: { kind: 'url', url: 'https://a.b' }, display: 'dock' });
  expect(r.ok && r.config.tiles[0].display).toBeUndefined();
  expect(r.ok && r.repaired).toBe(1);
});

test('表示のしかた: dock の不正な項目だけ落とす', () => {
  const r = parse1({ ...calcTile, display: 'dock', dock: { window: 5, closed: 'yes' } });
  expect(r.ok && r.config.tiles[0].dock).toEqual({});
  expect(r.ok && r.repaired).toBe(1);
});

test('表示のしかた: クリックで起動のタイルの dock は黙って落とす', () => {
  const r = parse1({ ...calcTile, display: 'launch', dock: { closed: true } });
  expect(r.ok && r.config.tiles[0].dock).toBeUndefined();
  expect(r.ok && r.repaired).toBe(0);
});

test('パネルの高さ: 以前の設定（高さなし）は 4:3 の高さを引き継ぎ、直した数に数えない', () => {
  const r = parseConfig({ version: 1, settings: { panelSize: 1200, panelHotkey: 'Control+Alt+Space' }, tiles: [] });
  expect(r.ok && r.config.settings.panelHeight).toBe(1118);
  expect(r.ok && r.repaired).toBe(0);
});

test('パネルの大きさ: 幅は 720〜2560、高さは 480〜1600 に収める', () => {
  const r = parseConfig({ version: 1, settings: { panelSize: 3000, panelHeight: 100 }, tiles: [] });
  expect(r.ok && r.config.settings).toMatchObject({ panelSize: 2560, panelHeight: 480 });
  const r2 = parseConfig({ version: 1, settings: { panelSize: 1400, panelHeight: 9000 }, tiles: [] });
  expect(r2.ok && r2.config.settings).toMatchObject({ panelSize: 1400, panelHeight: 1600 });
});

test('貼り付けたアプリの最小の大きさ（dock.min）を読む。おかしな値は捨てて 1 件の修理', () => {
  const tile = (dock: unknown) => ({ id: 'a', x: 0, y: 0, w: 20, h: 20, label: '電卓', trigger: 'double', hotkey: null, target: { kind: 'system', presetId: 'calc' }, display: 'dock', dock });
  const ok = parseConfig({ version: 1, settings: {}, tiles: [tile({ min: { width: 306.4, height: 493 } })] });
  expect(ok.ok && ok.config.tiles[0].dock).toEqual({ min: { width: 306, height: 493 } });
  expect(ok.ok && ok.repaired).toBe(0);
  const bad = parseConfig({ version: 1, settings: {}, tiles: [tile({ min: { width: -1, height: 'x' } })] });
  expect(bad.ok && bad.config.tiles[0].dock).toEqual({});
  expect(bad.ok && bad.repaired).toBe(1);
});
