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

test('すべてのプリセットに記号・種類・アイコンの取り元がある', () => {
  for (const p of PRESETS) {
    expect(p.symbol, p.id).toMatch(/^[a-z0-9_]+$/);
    if (p.id !== 'lock') expect(p.iconSources.length, p.id).toBeGreaterThan(0); // ロックは記号で表示する
    expect(['SYS', 'DIR', 'APP'], p.id).toContain(p.kind);
  }
});

test('フォルダーは DIR、標準ツールは APP、ほかは SYS', () => {
  for (const p of PRESETS) {
    const want = p.category === 'フォルダ' ? 'DIR' : p.category === 'ツール' ? 'APP' : 'SYS';
    expect(p.kind, p.id).toBe(want);
  }
});

test('絵文字を使わない', () => {
  for (const p of PRESETS) expect(JSON.stringify(p), p.id).not.toMatch(/\p{Extended_Pictographic}/u);
});

test('実際の場所があるフォルダーは Electron の場所の名前を持つ', () => {
  expect(findPreset('downloads')?.folder).toBe('downloads');
  expect(findPreset('documents')?.folder).toBe('documents');
  expect(findPreset('this-pc')?.folder).toBeUndefined();
});

test('Windows のショートカットキーがある機能は補足に出せる', () => {
  expect(findPreset('settings-home')?.shortcut).toBe('Win + I');
  expect(findPreset('explorer')?.shortcut).toBe('Win + E');
  expect(findPreset('taskmgr')?.shortcut).toBe('Ctrl + Shift + Esc');
});

test('付箋のプリセットがツールにある', () => {
  const p = findPreset('sticky-notes');
  expect(p).toMatchObject({ label: '付箋', category: 'ツール', symbol: 'sticky_note_2', kind: 'APP' });
  expect(p?.command).toEqual({ type: 'exec', file: 'explorer.exe', args: ['shell:AppsFolder\\Microsoft.MicrosoftStickyNotes_8wekyb3d8bbwe!App'] });
});
