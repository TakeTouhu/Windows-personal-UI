import { describe, expect, test, vi } from 'vitest';
import { createTileInfoResolver, iconSourcesFor, type TileInfoDeps } from '../../src/main/icons';
import { shellIconBitmap } from '../../src/main/win/shellIcon';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const pngUrl = 'data:image/png;base64,' + PNG.toString('base64');

function fakeDeps(over: Partial<TileInfoDeps> = {}): TileInfoDeps {
  return {
    shellIcon: () => null,
    fileIcon: async () => null,
    stat: async () => 'file',
    knownFolder: () => null,
    systemRoot: 'C:\\Windows',
    ...over,
  };
}

describe('iconSourcesFor', () => {
  test('アプリはアプリ ID を先に、ショートカット・exe を後ろに', () => {
    expect(iconSourcesFor({ kind: 'app', appId: 'A!b', name: 'A', lnkPath: 'C:\\s.lnk', exePath: 'C:\\a.exe' }, 'C:\\Windows')).toEqual([
      'shell:AppsFolder\\A!b',
      'C:\\s.lnk',
      'C:\\a.exe',
    ]);
    expect(iconSourcesFor({ kind: 'app', appId: 'A!b', name: 'A' }, 'C:\\Windows')).toEqual(['shell:AppsFolder\\A!b']);
  });
  test('プリセットの C:\\Windows は実際の SystemRoot に置き換える', () => {
    const s = iconSourcesFor({ kind: 'system', presetId: 'taskmgr' }, 'D:\\WIN');
    expect(s).toContain('D:\\WIN\\System32\\Taskmgr.exe');
    expect(s.join()).not.toContain('C:\\Windows');
  });
  test('パスはそのパス、URL と不明なプリセットは候補なし', () => {
    expect(iconSourcesFor({ kind: 'path', path: 'D:\\メモ 1.txt' }, 'C:\\Windows')).toEqual(['D:\\メモ 1.txt']);
    expect(iconSourcesFor({ kind: 'url', url: 'https://a.b' }, 'C:\\Windows')).toEqual([]);
    expect(iconSourcesFor({ kind: 'system', presetId: 'nope' }, 'C:\\Windows')).toEqual([]);
  });
});

describe('createTileInfoResolver', () => {
  test('最初に取れた取り元のアイコンを data URL で返す', async () => {
    const shellIcon = vi.fn((n: string, _size: number) => (n.endsWith('.lnk') ? PNG : null));
    const r = createTileInfoResolver(fakeDeps({ shellIcon }));
    expect((await r({ kind: 'app', appId: 'A!b', name: 'A', lnkPath: 'C:\\s.lnk', exePath: 'C:\\a.exe' })).icon).toBe(pngUrl);
    expect(shellIcon.mock.calls.map((c) => c[0])).toEqual(['shell:AppsFolder\\A!b', 'C:\\s.lnk']);
    expect(shellIcon.mock.calls[0][1]).toBe(64);
  });

  test('シェルで取れなければ fileIcon、それも無ければ null', async () => {
    const r1 = createTileInfoResolver(fakeDeps({ fileIcon: async (p) => (p === 'D:\\a.txt' ? 'data:x' : null) }));
    expect((await r1({ kind: 'path', path: 'D:\\a.txt' })).icon).toBe('data:x');
    const r2 = createTileInfoResolver(fakeDeps());
    expect((await r2({ kind: 'path', path: 'D:\\a.txt' })).icon).toBeNull();
  });

  test('fileIcon はファイルのパスだけに使い、shell: の名前には使わない', async () => {
    const fileIcon = vi.fn(async () => null);
    const r = createTileInfoResolver(fakeDeps({ fileIcon }));
    await r({ kind: 'app', appId: 'A!b', name: 'A', exePath: 'C:\\a.exe' });
    expect(fileIcon.mock.calls).toEqual([['C:\\a.exe']]);
  });

  test('シェルや fileIcon が例外を投げても null で続ける', async () => {
    const r = createTileInfoResolver(
      fakeDeps({
        shellIcon: () => {
          throw new Error('COM');
        },
        fileIcon: async (p) => (p === 'D:\\b.txt' ? 'data:y' : Promise.reject(new Error('io'))),
      }),
    );
    expect((await r({ kind: 'path', path: 'D:\\b.txt' })).icon).toBe('data:y');
    expect((await r({ kind: 'path', path: 'D:\\c.txt' })).icon).toBeNull();
  });

  test('URL は既定のブラウザーのアイコン（.url の関連付け）を fileIcon で取る', async () => {
    const fileIcon = vi.fn(async (p: string) => (p.endsWith('.url') ? 'data:browser' : null));
    const r = createTileInfoResolver(fakeDeps({ fileIcon }));
    expect((await r({ kind: 'url', url: 'https://example.com' })).icon).toBe('data:browser');
  });

  test('isDir: パスは stat の結果、プリセットのフォルダーは true、それ以外は null', async () => {
    const r = createTileInfoResolver(
      fakeDeps({ stat: async (p) => (p === 'D:\\Projects' ? 'dir' : p === 'D:\\a.txt' ? 'file' : Promise.reject(new Error('ENOENT'))) }),
    );
    expect((await r({ kind: 'path', path: 'D:\\Projects' })).isDir).toBe(true);
    expect((await r({ kind: 'path', path: 'D:\\a.txt' })).isDir).toBe(false);
    expect((await r({ kind: 'path', path: 'D:\\gone' })).isDir).toBeNull();
    expect((await r({ kind: 'system', presetId: 'downloads' })).isDir).toBe(true);
    expect((await r({ kind: 'system', presetId: 'taskmgr' })).isDir).toBeNull();
    expect((await r({ kind: 'app', appId: 'a', name: 'A' })).isDir).toBeNull();
  });

  test('location: プリセットのフォルダーは knownFolder の値、shell 名だけのもの（PC など）は null', async () => {
    const r = createTileInfoResolver(fakeDeps({ knownFolder: (n) => (n === 'downloads' ? 'C:\\Users\\u\\Downloads' : null) }));
    expect((await r({ kind: 'system', presetId: 'downloads' })).location).toBe('C:\\Users\\u\\Downloads');
    expect((await r({ kind: 'system', presetId: 'this-pc' })).location).toBeNull();
    expect((await r({ kind: 'path', path: 'D:\\Projects' })).location).toBeNull();
  });

  test('プリセットのフォルダーは shell 名で取れなければ実際の場所でも試す', async () => {
    const shellIcon = vi.fn((n: string) => (n === 'C:\\Users\\u\\Downloads' ? PNG : null));
    const r = createTileInfoResolver(fakeDeps({ shellIcon, knownFolder: () => 'C:\\Users\\u\\Downloads' }));
    expect((await r({ kind: 'system', presetId: 'downloads' })).icon).toBe(pngUrl);
  });

  test('同じ target は 1 回だけ調べる', async () => {
    const shellIcon = vi.fn(() => PNG);
    const r = createTileInfoResolver(fakeDeps({ shellIcon }));
    const a = r({ kind: 'path', path: 'D:\\a' });
    const b = r({ kind: 'path', path: 'D:\\a' });
    expect(a).toBe(b);
    await a;
    expect(shellIcon).toHaveBeenCalledTimes(1);
  });
});

describe('shellIconBitmap', () => {
  test.runIf(process.platform !== 'win32')('Windows 以外では null（例外を投げない）', () => {
    expect(shellIconBitmap('C:\\Windows\\System32\\notepad.exe', 64)).toBeNull();
  });

  test.runIf(process.platform === 'win32')('Windows ではメモ帳のアイコンの画素が取れる', () => {
    const b = shellIconBitmap(`${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\notepad.exe`, 64);
    expect(b).not.toBeNull();
    if (!b) return;
    expect(b.width).toBeGreaterThanOrEqual(32);
    expect(b.height).toBe(b.width);
    expect(b.bgra.length).toBe(b.width * b.height * 4);
    let opaque = 0;
    for (let i = 3; i < b.bgra.length; i += 4) if (b.bgra[i] > 0) opaque++;
    expect(opaque).toBeGreaterThan(0);
  });

  test.runIf(process.platform === 'win32')('Windows では shell: の名前（ダウンロード）と存在しないパスを扱える', () => {
    expect(shellIconBitmap('shell:Downloads', 64)).not.toBeNull();
    expect(shellIconBitmap('C:\\no\\such\\file.exe', 64)).toBeNull();
  });
});

describe('つながらない場所のアイコン（本体を止めない）', () => {
  test('見つからないパス（切れたネットワークドライブなど）にはシェルもファイルのアイコンも問い合わせない', async () => {
    const shellIcon = vi.fn(() => PNG);
    const fileIcon = vi.fn(async () => pngUrl);
    const resolve = createTileInfoResolver(fakeDeps({ shellIcon, fileIcon, stat: async () => null }));
    const info = await resolve({ kind: 'path', path: '\\\\nas\\share\\メモ.txt' });
    expect(info.icon).toBeNull();
    expect(shellIcon).not.toHaveBeenCalled();
    expect(fileIcon).not.toHaveBeenCalled();
  });

  test('アプリのショートカットや exe が見つからなければ、アプリ ID だけで問い合わせる', async () => {
    const shellIcon = vi.fn((_name: string) => null);
    const resolve = createTileInfoResolver(
      fakeDeps({ shellIcon, stat: async (p) => (p === 'C:\\ok.exe' ? 'file' : null) }),
    );
    await resolve({ kind: 'app', appId: 'A!b', name: 'A', lnkPath: 'Z:\\gone.lnk', exePath: 'C:\\ok.exe' });
    expect(shellIcon.mock.calls.map((c) => c[0])).toEqual(['shell:AppsFolder\\A!b', 'C:\\ok.exe']);
  });
});
