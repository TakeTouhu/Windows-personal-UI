import { expect, test } from 'vitest';
import { launch, splitArgs, type LaunchDeps } from '../../src/main/launcher';

function fakeDeps(opts: { focus?: boolean; openPathError?: string; execRejects?: Error } = {}) {
  const calls: unknown[][] = [];
  const deps: LaunchDeps & { calls: unknown[][] } = {
    calls,
    async openPath(p) {
      calls.push(['openPath', p]);
      return opts.openPathError ?? '';
    },
    async openExternal(u) {
      calls.push(['openExternal', u]);
    },
    async shellExecute(file, params, cwd) {
      calls.push(['shell', file, params, cwd]);
      if (opts.execRejects) throw opts.execRejects;
    },
    focusExisting(exe) {
      calls.push(['focus', exe]);
      return !!opts.focus;
    },
  };
  return deps;
}

test('splitArgs handles quotes and Japanese', () => {
  expect(splitArgs('--a "b c" d')).toEqual(['--a', 'b c', 'd']);
  expect(splitArgs('"--profile=a b"  ファイル')).toEqual(['--profile=a b', 'ファイル']);
  expect(splitArgs('   ')).toEqual([]);
});

test('path with spaces and Japanese is opened as-is', async () => {
  const d = fakeDeps();
  expect(await launch({ kind: 'path', path: 'C:\\Users\\山田\\My Docs\\メモ 1.txt' }, d)).toEqual({ ok: true, focused: false });
  expect(d.calls).toEqual([['openPath', 'C:\\Users\\山田\\My Docs\\メモ 1.txt']]);
});

test('exe with args is started by the shell with the args verbatim, in its own folder; running exe is focused instead', async () => {
  const d = fakeDeps();
  await launch({ kind: 'path', path: 'C:\\Tools\\a b.exe', args: '"--x=1 2" y' }, d);
  expect(d.calls).toContainEqual(['shell', 'C:\\Tools\\a b.exe', '"--x=1 2" y', 'C:\\Tools']);
  const f = fakeDeps({ focus: true });
  expect(await launch({ kind: 'path', path: 'C:\\Tools\\a.EXE' }, f)).toEqual({ ok: true, focused: true });
  expect(f.calls).toEqual([['focus', 'C:\\Tools\\a.EXE']]);
});

test('any file with args (a .bat, a folder) also goes through the shell', async () => {
  const d = fakeDeps();
  await launch({ kind: 'path', path: 'C:\\スクリプト\\run me.bat', args: '/select,"C:\\a b\\x"' }, d);
  expect(d.calls).toEqual([['shell', 'C:\\スクリプト\\run me.bat', '/select,"C:\\a b\\x"', 'C:\\スクリプト']]);
});

test('openPath error string becomes a failure', async () => {
  const d = fakeDeps({ openPathError: 'Failed to open path' });
  expect(await launch({ kind: 'path', path: 'C:\\nope' }, d)).toEqual({ ok: false, error: 'Failed to open path' });
});

test('app: focus by exe, else shortcut, else AppsFolder', async () => {
  const app = { kind: 'app', appId: 'Chrome', name: 'Chrome', lnkPath: 'C:\\x\\Chrome.lnk', exePath: 'C:\\c\\chrome.exe' } as const;
  const a = fakeDeps({ focus: true });
  await launch(app, a);
  expect(a.calls).toEqual([['focus', 'C:\\c\\chrome.exe']]);
  const b = fakeDeps();
  await launch(app, b);
  expect(b.calls.at(-1)).toEqual(['openPath', 'C:\\x\\Chrome.lnk']);
  const c = fakeDeps();
  await launch({ kind: 'app', appId: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App', name: '電卓' }, c);
  expect(c.calls).toEqual([['shell', 'explorer.exe', 'shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App', undefined]]);
});

test('system presets run their command', async () => {
  const d = fakeDeps();
  await launch({ kind: 'system', presetId: 'settings-display' }, d);
  await launch({ kind: 'system', presetId: 'downloads' }, d);
  await launch({ kind: 'system', presetId: 'taskmgr' }, d);
  await launch({ kind: 'system', presetId: 'devmgmt' }, d);
  expect(d.calls).toEqual([
    ['openExternal', 'ms-settings:display'],
    ['shell', 'explorer.exe', 'shell:Downloads', undefined],
    ['shell', 'taskmgr.exe', '', undefined],
    ['shell', 'mmc.exe', 'devmgmt.msc', undefined],
  ]);
  expect(await launch({ kind: 'system', presetId: 'nope' }, d)).toEqual({ ok: false, error: '不明な機能です: nope' });
});

test('url: only launchable schemes', async () => {
  const d = fakeDeps();
  expect(await launch({ kind: 'url', url: 'https://example.com' }, d)).toEqual({ ok: true, focused: false });
  expect(await launch({ kind: 'url', url: 'javascript:alert(1)' }, d)).toEqual({ ok: false, error: 'このURLは開けません' });
});

test('a start that fails after the call returns becomes a failure', async () => {
  const d = fakeDeps({ execRejects: new Error('ファイルが見つかりません') });
  expect(await launch({ kind: 'system', presetId: 'calc' }, d)).toEqual({ ok: false, error: 'ファイルが見つかりません' });
  expect(await launch({ kind: 'path', path: 'C:\\gone\\app.exe', args: '-x' }, d)).toEqual({ ok: false, error: 'ファイルが見つかりません' });
});
