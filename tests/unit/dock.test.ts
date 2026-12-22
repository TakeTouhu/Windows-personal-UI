import { describe, expect, it } from 'vitest';
import { DockManager } from '../../src/main/dock';
import { calcTile, deps, fakeApi, fakeWin, GEOM, PLACED } from './dockFakes';

const H = 1n;

describe('DockManager: すでに開いている窓を貼り付ける', () => {
  it('貼り付け: 見える枠をグリッドに合わせ、元の位置を記録する', () => {
    const f = fakeApi([fakeWin(1)]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile()], GEOM);
    expect(f.of('place')).toEqual([['place', H, PLACED]]);
    expect(t.lastState()).toEqual({ c: 'docked' });
    expect(t.saved.at(-1)).toEqual([{ tileId: 'c', hwnd: '1', pid: 1, original: { x: 500, y: 500, width: 320, height: 500 } }]);
  });

  it('追従: パネルが動くと一緒に動く', () => {
    const f = fakeApi([fakeWin(1)]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile()], GEOM);
    f.clear();
    m.update([calcTile()], { ...GEOM, bounds: { ...GEOM.bounds, x: 200 } });
    expect(f.of('place')).toEqual([['place', H, { ...PLACED, x: PLACED.x + 100 }]]);
  });

  it('重なり順: パネルが前面に来たら、貼り付けた窓をその上に出す', () => {
    const f = fakeApi([fakeWin(1)]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile()], GEOM);
    f.clear();
    m.onPanelFocus();
    expect(f.of('raise')).toEqual([['raise', H]]);
  });

  it('最小化と復帰: パネルと一緒に隠れて、戻る', () => {
    const f = fakeApi([fakeWin(1)]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile()], GEOM);
    f.clear();
    m.onMinimize();
    expect(f.calls).toEqual([['minimize', H]]);
    f.clear();
    m.onRestore();
    expect(f.calls.map((c) => c[0])).toEqual(['restore', 'place', 'raise']);
  });

  it('隠す: 編集中やダイアログの間は前面化しない最小化で隠し、その間は置き直さない', () => {
    const f = fakeApi([fakeWin(1)]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile()], GEOM);
    f.clear();
    m.setBlocked(true);
    expect(f.calls).toEqual([['minimize', H]]);
    f.clear();
    m.update([calcTile()], { ...GEOM, bounds: { ...GEOM.bounds, x: 300 } });
    m.tick();
    expect(f.of('place')).toEqual([]);
    m.setBlocked(false);
    expect(f.calls.map((c) => c[0])).toEqual(['restore', 'place', 'raise']);
    expect(f.of('place')[0][2]).toMatchObject({ x: PLACED.x + 200 });
  });

  it('常に手前: パネルに合わせて、貼り付けた窓も常に手前にする・戻す', () => {
    const f = fakeApi([fakeWin(1)]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile()], { ...GEOM, alwaysOnTop: true });
    expect(f.of('topmost')).toEqual([['topmost', H, true]]);
    f.clear();
    m.update([calcTile()], GEOM);
    expect(f.of('topmost')).toEqual([['topmost', H, false]]);
  });

  it('動かされた・最大化された窓は、次の確認でグリッドに戻す', () => {
    const f = fakeApi([fakeWin(1)]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile()], GEOM);
    f.clear();
    m.tick();
    expect(f.of('place')).toEqual([]);
    f.wins[0].rect = { x: 0, y: 0, width: 1920, height: 1040 };
    f.wins[0].info.maximized = true;
    m.tick();
    expect(f.of('place')).toEqual([['place', H, PLACED]]);
  });

  it('利用者が貼り付けた窓だけを最小化したときは、そのままにする', () => {
    const f = fakeApi([fakeWin(1)]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile()], GEOM);
    f.wins[0].info.minimized = true;
    f.wins[0].rect = { x: -32000, y: -32000, width: 160, height: 28 };
    f.clear();
    m.tick();
    expect(f.calls).toEqual([]);
  });

  it('閉じられた窓: 「閉じられています」にして記録し、勝手に貼り直さない', () => {
    const f = fakeApi([fakeWin(1)]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile()], GEOM);
    f.wins.length = 0;
    m.tick();
    expect(t.lastState()).toEqual({ c: 'closed' });
    expect(t.d.setClosed).toHaveBeenCalledWith('c', true);
    expect(t.saved.at(-1)).toEqual([]);
    f.wins.push(fakeWin(2));
    f.clear();
    m.update([calcTile({ window: '電卓', closed: true })], GEOM);
    m.tick();
    expect(f.of('place')).toEqual([]);
    expect(t.lastState()).toEqual({ c: 'closed' });
  });

  it('はみ出し: アプリの最小の大きさがグリッドより大きいと、貼り付けごとに 1 回だけ知らせる', () => {
    const f = fakeApi([fakeWin(1, {}, { min: { width: 336, height: 500 } })]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile()], GEOM);
    expect(t.emits.at(-1)?.notice).toBe('電卓はグリッドより大きいため、はみ出しています');
    const n = t.emits.length;
    m.update([calcTile()], { ...GEOM, bounds: { ...GEOM.bounds, x: 200 } });
    m.tick();
    expect(t.emits.slice(n).every((e) => e.notice === null)).toBe(true);
    // 見える枠の左上はグリッドに合っている
    expect(f.wins[0].rect.x + 7).toBe(128 + 100);
  });

  it('やめる: クリックで起動に変えると、常に手前を外して元の位置に戻す', () => {
    const f = fakeApi([fakeWin(1)]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile()], { ...GEOM, alwaysOnTop: true });
    f.clear();
    m.update([calcTile(undefined, { display: 'launch' })], { ...GEOM, alwaysOnTop: true });
    expect(f.calls).toEqual([
      ['topmost', H, false],
      ['place', H, { x: 500, y: 500, width: 320, height: 500 }],
    ]);
    expect(t.saved.at(-1)).toEqual([]);
    expect(t.lastState()).toEqual({});
  });

  it('終了時: 隠していた窓も表示に戻し、元の位置に戻す', () => {
    const f = fakeApi([fakeWin(1)]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile()], GEOM);
    m.onMinimize();
    f.clear();
    m.releaseAll();
    expect(f.calls).toEqual([
      ['restore', H],
      ['place', H, { x: 500, y: 500, width: 320, height: 500 }],
    ]);
    expect(t.saved.at(-1)).toEqual([]);
  });

  it('同じ窓を 2 つのグリッドに貼ろうとすると、後のグリッドは「別のグリッドに表示中」', () => {
    const f = fakeApi([fakeWin(1)]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile(), calcTile(undefined, { id: 'd', x: 20 })], GEOM);
    expect(t.lastState()).toEqual({ c: 'docked', d: 'taken' });
  });

  it('Windows の操作が失敗しても止まらず、そのグリッドは「表示できませんでした」', () => {
    const f = fakeApi([fakeWin(1, {}, { failPlace: true }), fakeWin(2, { title: 'メモ帳', exe: 'C:\\Windows\\notepad.exe' })]);
    f.api.raise = () => {
      throw new Error('access denied');
    };
    const t = deps(f.api);
    const m = new DockManager(t.d);
    const note = calcTile({ window: 'メモ帳' }, { id: 'n', x: 20, label: 'メモ帳', target: { kind: 'system', presetId: 'notepad' } });
    expect(() => m.update([calcTile(), note], GEOM)).not.toThrow();
    expect(t.lastState()).toEqual({ c: 'failed', n: 'docked' });
  });

  it('異常終了の後: 前回の窓が最小化のまま残っていれば、表示に戻して同じグリッドに貼り直す', () => {
    const f = fakeApi([fakeWin(1, { minimized: true })]);
    const original = { x: 10, y: 20, width: 300, height: 400 };
    const t = deps(f.api, [{ tileId: 'c', hwnd: '1', pid: 1, original }]);
    const m = new DockManager(t.d);
    m.update([calcTile({})], GEOM);
    expect(f.calls.map((c) => c[0]).slice(0, 2)).toEqual(['restore', 'place']);
    expect(t.lastState()).toEqual({ c: 'docked' });
    f.clear();
    m.releaseAll();
    expect(f.of('place')).toEqual([['place', H, original]]);
  });

  it('前回の記録の窓が別のプロセスのものなら使わない', () => {
    const f = fakeApi([fakeWin(1, { pid: 99 })]);
    const t = deps(f.api, [{ tileId: 'c', hwnd: '1', pid: 1, original: null }]);
    const m = new DockManager(t.d);
    m.update([calcTile({ window: 'ほかのタイトル' })], GEOM);
    expect(f.of('place')).toEqual([]);
  });

  it('ownsForeground: 貼り付けた窓が前面なら true', () => {
    const f = fakeApi([fakeWin(1)]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile()], GEOM);
    expect(m.ownsForeground()).toBe(false);
    f.setForeground(H);
    expect(m.ownsForeground()).toBe(true);
  });

  it('focusTile: 貼り付け中ならその窓を前面に出す', async () => {
    const f = fakeApi([fakeWin(1)]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile()], GEOM);
    await expect(m.focusTile('c')).resolves.toEqual({ ok: true, focused: true });
    expect(f.of('activate')).toEqual([['activate', H]]);
  });
});
