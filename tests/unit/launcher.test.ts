import { expect, test } from 'vitest';
import { launch, splitArgs, type LaunchDeps } from '../../src/main/launcher';

function fakeDeps(opts: { focus?: boolean; openPathError?: string; spawnThrows?: Error } = {}) {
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
    spawnDetached(file, args) {
      calls.push(['spawn', file, args]);
      if (opts.spawnThrows) throw opts.spawnThrows;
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

test('exe with args is spawned; running exe is focused instead', async () => {
  const d = fakeDeps();
  await launch({ kind: 'path', path: 'C:\\Tools\\a b.exe', args: '"--x=1 2" y' }, d);
  expect(d.calls).toContainEqual(['spawn', 'C:\\Tools\\a b.exe', ['--x=1 2', 'y']]);
  const f = fakeDeps({ focus: true });
  expect(await launch({ kind: 'path', path: 'C:\\Tools\\a.EXE' }, f)).toEqual({ ok: true, focused: true });
  expect(f.calls).toEqual([['focus', 'C:\\Tools\\a.EXE']]);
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
  expect(c.calls).toEqual([['spawn', 'explorer.exe', ['shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App']]]);
});

test('system presets run their command', async () => {
  const d = fakeDeps();
  await launch({ kind: 'system', presetId: 'settings-display' }, d);
  await launch({ kind: 'system', presetId: 'downloads' }, d);
  expect(d.calls).toEqual([
    ['openExternal', 'ms-settings:display'],
    ['spawn', 'explorer.exe', ['shell:Downloads']],
  ]);
  expect(await launch({ kind: 'system', presetId: 'nope' }, d)).toEqual({ ok: false, error: '不明な機能です: nope' });
});

test('url: only launchable schemes', async () => {
  const d = fakeDeps();
  expect(await launch({ kind: 'url', url: 'https://example.com' }, d)).toEqual({ ok: true, focused: false });
  expect(await launch({ kind: 'url', url: 'javascript:alert(1)' }, d)).toEqual({ ok: false, error: 'このURLは開けません' });
});

test('thrown errors become failures', async () => {
  const d = fakeDeps({ spawnThrows: new Error('ENOENT') });
  expect(await launch({ kind: 'system', presetId: 'calc' }, d)).toEqual({ ok: false, error: 'ENOENT' });
});
