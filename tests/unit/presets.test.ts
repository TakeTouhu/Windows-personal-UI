import { expect, test } from 'vitest';
import { findPreset, PRESETS } from '../../src/shared/presets';

test('preset ids are unique and default-config presets exist', () => {
  expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
  for (const id of ['settings-home', 'explorer', 'downloads', 'calc', 'taskmgr']) expect(findPreset(id)).toBeDefined();
});

test('no dangerous presets', () => {
  const text = JSON.stringify(PRESETS);
  expect(text).not.toMatch(/shutdown|logoff|restart/i);
});
