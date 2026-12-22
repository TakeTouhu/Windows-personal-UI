import { expect, test } from 'vitest';
import { dockability } from '../../src/shared/dockable';

const no = (reason: string) => ({ ok: false, reason });

test('アプリ: アプリ ID と exe のファイル名（小文字）で見分ける', () => {
  expect(dockability({ kind: 'app', appId: 'A!b', name: 'A', exePath: 'C:\\X\\App.EXE' })).toEqual({ ok: true, id: { aumids: ['A!b'], exes: ['app.exe'] } });
  expect(dockability({ kind: 'app', appId: 'A!b', name: 'A' })).toEqual({ ok: true, id: { aumids: ['A!b'], exes: [] } });
});

test('パス: exe だけ。ほかのファイルやフォルダーは不可', () => {
  expect(dockability({ kind: 'path', path: 'D:\\tools\\foo.exe' })).toEqual({ ok: true, id: { aumids: [], exes: ['foo.exe'] } });
  expect(dockability({ kind: 'path', path: 'D:\\メモ.txt' })).toEqual(no('ファイルやフォルダーはパネル上に表示できません'));
  expect(dockability({ kind: 'path', path: 'D:\\Projects' })).toEqual(no('ファイルやフォルダーはパネル上に表示できません'));
});

test('URL と未登録は不可', () => {
  expect(dockability({ kind: 'url', url: 'https://a.b' })).toEqual(no('URL はパネル上に表示できません'));
  expect(dockability(null)).toEqual(no('登録先を選んでください'));
});

test('ツールのプリセットは貼り付けられる', () => {
  const calc = dockability({ kind: 'system', presetId: 'calc' });
  expect(calc.ok && calc.id.aumids).toContain('Microsoft.WindowsCalculator_8wekyb3d8bbwe!App');
  expect(calc.ok && calc.id.exes).toEqual(['calculatorapp.exe', 'calc.exe']);
  for (const id of ['notepad', 'paint', 'sticky-notes']) expect(dockability({ kind: 'system', presetId: id }).ok).toBe(true);
});

test('貼り付けられないプリセットは理由を返す', () => {
  const r = (presetId: string) => dockability({ kind: 'system', presetId });
  expect(r('snip')).toEqual(no('画面の切り取りは窓を持たないため、パネル上に表示できません'));
  for (const id of ['cmd', 'powershell', 'terminal']) expect(r(id)).toEqual(no('ターミナルのタブとして開くため、パネル上に表示できません'));
  for (const id of ['taskmgr', 'regedit', 'services', 'devmgmt']) expect(r(id)).toEqual(no('管理者の権限で動くため、パネル上に表示できません'));
  expect(r('settings-sound')).toEqual(no('設定のページはパネル上に表示できません'));
  expect(r('downloads')).toEqual(no('フォルダーはパネル上に表示できません'));
  expect(r('lock')).toEqual(no('窓を持たない操作のため、パネル上に表示できません'));
});
