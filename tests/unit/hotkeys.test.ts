import { expect, test } from 'vitest';
import { defaultConfig } from '../../src/shared/config';
import type { Config, Tile } from '../../src/shared/types';
import { applyHotkeys, type HotkeyRegistrar } from '../../src/main/hotkeys';

function configWith(tiles: Array<Partial<Tile> & { id: string }>): Config {
  const c = defaultConfig();
  c.tiles = tiles.map((t, i) => ({
    x: i * 10, y: 0, w: 10, h: 10, label: t.id, color: 'slate', trigger: 'double', hotkey: null, target: null, ...t,
  }));
  return c;
}

test('applyHotkeys registers panel and tile hotkeys, reports failures', () => {
  const taken = new Set(['Control+Alt+X']);
  const registered = new Map<string, () => void>();
  let cleared = 0;
  const reg: HotkeyRegistrar = {
    register: (a, cb) => {
      if (taken.has(a) || registered.has(a)) return false;
      registered.set(a, cb);
      return true;
    },
    unregisterAll: () => {
      cleared++;
      registered.clear();
    },
  };
  const launched: string[] = [];
  let toggled = 0;
  const cfg = configWith([
    { id: 'a', hotkey: 'Control+Alt+A' },
    { id: 'b', hotkey: 'Control+Alt+A' },
    { id: 'c', hotkey: 'Control+Alt+X' },
    { id: 'd', hotkey: 'Control+Alt+Space' },
    { id: 'e', hotkey: null },
  ]);
  const st = applyHotkeys(reg, cfg, { togglePanel: () => toggled++, launchTile: (id) => launched.push(id) });
  expect(cleared).toBe(1);
  expect(st).toEqual({ panel: true, failedTileIds: ['b', 'c', 'd'] });
  registered.get('Control+Alt+A')!();
  registered.get('Control+Alt+Space')!();
  expect(launched).toEqual(['a']);
  expect(toggled).toBe(1);
});

test('applyHotkeys reports panel hotkey failure', () => {
  const reg: HotkeyRegistrar = { register: () => false, unregisterAll: () => {} };
  expect(applyHotkeys(reg, defaultConfig(), { togglePanel() {}, launchTile() {} }).panel).toBe(false);
});
