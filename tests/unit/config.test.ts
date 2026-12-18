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
  const r = parseConfig({ version: 1, settings: { panelSize: 5000, hideOnBlur: 'yes', panelHotkey: 'Control+Alt+P' }, tiles: [] });
  expect(r.ok && r.config.settings).toEqual({ ...DEFAULT_SETTINGS, panelSize: 1000, panelHotkey: 'Control+Alt+P' });
});

test('drops structurally invalid or overlapping tiles, repairs soft fields', () => {
  const base = { label: 'x', color: 'slate', trigger: 'double', hotkey: null, target: null };
  const r = parseConfig({
    version: 1,
    settings: {},
    tiles: [
      { ...base, id: 'a', x: 0, y: 0, w: 10, h: 10, color: 'pink' },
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
  expect(r.config.tiles[0].color).toBe('slate');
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
