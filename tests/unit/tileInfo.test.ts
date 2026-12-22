import { describe, expect, test } from 'vitest';
import {
  tileLayout,
  categoryOf,
  fallbackSymbol,
  firstMatch,
  formatHotkey,
  inCategory,
  matchesQuery,
  subtitle,
  tileKind,
  type TargetInfo,
} from '../../src/shared/tileInfo';
import type { Tile } from '../../src/shared/types';

const tileWith = (p: Partial<Tile>): Tile => ({
  id: p.id ?? 't',
  x: 0, y: 0, w: 20, h: 20,
  label: 'x', trigger: 'double', hotkey: null, target: null,
  ...p,
});
const info = (p: Partial<TargetInfo>): TargetInfo => ({ icon: null, isDir: null, location: null, ...p });

describe('tileKind', () => {
  test('登録の種類ではなく中身で分ける', () => {
    expect(tileKind({ kind: 'app', appId: 'x', name: 'X' }, null)).toBe('APP');
    expect(tileKind({ kind: 'path', path: 'C:\\Tools\\a.exe' }, false)).toBe('APP');
    expect(tileKind({ kind: 'path', path: 'C:\\Tools\\run.CMD' }, null)).toBe('APP');
    expect(tileKind({ kind: 'path', path: 'C:\\Users\\u\\Desktop\\Code.lnk' }, false)).toBe('APP');
    expect(tileKind({ kind: 'path', path: 'D:\\Projects' }, true)).toBe('DIR');
    expect(tileKind({ kind: 'path', path: 'D:\\Projects' }, null)).toBe('DIR'); // 調べられない: 拡張子なし → DIR
    expect(tileKind({ kind: 'path', path: 'D:\\メモ 1.txt' }, null)).toBe('FILE');
    expect(tileKind({ kind: 'path', path: 'D:\\メモ 1.txt' }, false)).toBe('FILE');
    expect(tileKind({ kind: 'path', path: 'D:\\backup.exe' }, true)).toBe('DIR'); // 本当にフォルダーならフォルダー
    expect(tileKind({ kind: 'system', presetId: 'downloads' }, null)).toBe('DIR');
    expect(tileKind({ kind: 'system', presetId: 'calc' }, null)).toBe('APP');
    expect(tileKind({ kind: 'system', presetId: 'taskmgr' }, null)).toBe('SYS');
    expect(tileKind({ kind: 'system', presetId: 'lock' }, null)).toBe('SYS');
    expect(tileKind({ kind: 'url', url: 'https://example.com' }, null)).toBe('URL');
  });
});

test('categoryOf: DIR と FILE は files', () => {
  expect(categoryOf('FILE')).toBe('files');
  expect(categoryOf('DIR')).toBe('files');
  expect(categoryOf('SYS')).toBe('system');
  expect(categoryOf('APP')).toBe('app');
  expect(categoryOf('URL')).toBe('url');
});

test('inCategory: all はすべて、未設定のグリッドは all のときだけ', () => {
  const app = tileWith({ target: { kind: 'app', appId: 'x', name: 'X' } });
  expect(inCategory(app, 'all', null)).toBe(true);
  expect(inCategory(app, 'app', null)).toBe(true);
  expect(inCategory(app, 'system', null)).toBe(false);
  const empty = tileWith({ target: null });
  expect(inCategory(empty, 'all', null)).toBe(true);
  expect(inCategory(empty, 'app', null)).toBe(false);
});

test('matchesQuery: 名前と登録先を大文字小文字無視の部分一致で探す', () => {
  const t = tileWith({ label: '作業', target: { kind: 'path', path: 'D:\\Projects\\Monolith' } });
  expect(matchesQuery(t, 'monolith')).toBe(true);
  expect(matchesQuery(t, '作業')).toBe(true);
  expect(matchesQuery(t, '  ')).toBe(true);
  expect(matchesQuery(t, 'zzz')).toBe(false);
  expect(matchesQuery(tileWith({ label: 'T', target: { kind: 'system', presetId: 'taskmgr' } }), 'タスク')).toBe(true); // プリセット名
  expect(matchesQuery(tileWith({ label: 'C', target: { kind: 'app', appId: 'a', name: 'Visual Studio Code' } }), 'studio')).toBe(true);
  expect(matchesQuery(tileWith({ label: 'G', target: { kind: 'url', url: 'https://github.com' } }), 'GITHUB')).toBe(true);
  expect(matchesQuery(tileWith({ label: 'Ｃｈｒｏｍｅ' }), 'chrome')).toBe(true); // 全角も同じ文字として扱う
});

test('subtitle: ホットキー > パス / ドメイン / ショートカット / 分類名 / アプリ', () => {
  expect(subtitle(tileWith({ hotkey: 'Control+Alt+V', target: { kind: 'path', path: 'D:\\a' } }), null)).toBe('Ctrl + Alt + V');
  expect(subtitle(tileWith({ target: { kind: 'path', path: 'D:\\Projects' } }), null)).toBe('D:\\Projects');
  expect(subtitle(tileWith({ target: { kind: 'url', url: 'https://www.example.com/a?b' } }), null)).toBe('www.example.com');
  expect(subtitle(tileWith({ target: { kind: 'url', url: 'mailto:a@b.c' } }), null)).toBe('mailto:a@b.c');
  expect(subtitle(tileWith({ target: { kind: 'system', presetId: 'settings-home' } }), null)).toBe('Win + I');
  expect(subtitle(tileWith({ target: { kind: 'system', presetId: 'taskmgr' } }), null)).toBe('Ctrl + Shift + Esc');
  expect(subtitle(tileWith({ target: { kind: 'system', presetId: 'services' } }), null)).toBe('管理ツール');
  expect(subtitle(tileWith({ target: { kind: 'system', presetId: 'downloads' } }), info({ isDir: true, location: 'C:\\Users\\u\\Downloads' }))).toBe('C:\\Users\\u\\Downloads');
  expect(subtitle(tileWith({ target: { kind: 'system', presetId: 'this-pc' } }), null)).toBe('Windows のフォルダー');
  expect(subtitle(tileWith({ target: { kind: 'app', appId: 'x', name: 'X' } }), null)).toBe('アプリ');
  expect(subtitle(tileWith({ target: null }), null)).toBe('未設定');
});

test('formatHotkey', () => {
  expect(formatHotkey('Control+Shift+Super+F5')).toBe('Ctrl + Shift + Win + F5');
});

test('firstMatch: 一番上、同じ高さなら一番左', () => {
  const tiles = [tileWith({ id: 'r', x: 30, y: 0 }), tileWith({ id: 'l', x: 0, y: 0 }), tileWith({ id: 'd', x: 0, y: 20 })];
  expect(firstMatch(tiles, () => true)?.id).toBe('l');
  expect(firstMatch(tiles, (t) => t.id !== 'l')?.id).toBe('r');
  expect(firstMatch(tiles, () => false)).toBeNull();
});

test('fallbackSymbol: 種類ごとの記号（Material Symbols の名前）', () => {
  expect(fallbackSymbol('APP')).toBe('apps');
  expect(fallbackSymbol('SYS')).toBe('settings');
  expect(fallbackSymbol('DIR')).toBe('folder');
  expect(fallbackSymbol('FILE')).toBe('description');
  expect(fallbackSymbol('URL')).toBe('language');
});

describe('tileLayout: タイルの大きさ（目盛り）で中身の並べ方を決める', () => {
  test.each([
    [7, 20, 'icon'],
    [20, 7, 'icon'],
    [8, 8, 'compact'],
    [16, 10, 'compact'],
    [20, 10, 'wide'], // 幅がちょうど高さの 2 倍 → 横長（仕様: 2 倍以上）
    [40, 10, 'wide'],
    [40, 20, 'wide'],
    [20, 20, 'normal'],
    [30, 16, 'normal'],
    [35, 40, 'normal'],
    [40, 40, 'large'],
    [36, 36, 'large'],
    [80, 30, 'wide'],
  ] as const)('%i×%i → %s', (w, h, want) => {
    expect(tileLayout(w, h)).toBe(want);
  });
});
