import { describe, expect, it, vi } from 'vitest';
import { DockManager } from '../../src/main/dock';
import { calcTile, deps, fakeApi, fakeWin, GEOM, PLACED, WANT } from './dockFakes';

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

  it('はみ出し: 最小の大きさを測れたアプリは、はみ出させずに「入りきりません」にする（はみ出しのお知らせは出さない）', () => {
    const f = fakeApi([fakeWin(1, {}, { min: { width: 336, height: 500 } })]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile()], GEOM);
    expect(t.emits.every((e) => e.notice === null)).toBe(true);
    expect(t.lastState()).toEqual({ c: 'nospace' });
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

describe('DockManager: 起動して新しく開いた窓を待つ', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it('新しく開いた窓: 起動して、現れた窓を貼る', () => {
    const f = fakeApi([]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile({})], GEOM);
    expect(t.d.launch).toHaveBeenCalledTimes(1);
    expect(t.lastState()).toEqual({ c: 'starting' });
    m.update([calcTile({})], GEOM);
    expect(t.d.launch).toHaveBeenCalledTimes(1);
    f.wins.push(fakeWin(1));
    m.tick();
    expect(t.lastState()).toEqual({ c: 'docked' });
    expect(f.of('place')).toEqual([['place', H, PLACED]]);
    // 新しく開いた窓は、やめても元の位置へは戻さない
    expect(t.saved.at(-1)).toEqual([{ tileId: 'c', hwnd: '1', pid: 1, original: null }]);
  });

  it('すでに開いている窓は持っていかず、起動後に現れた窓を貼る', () => {
    const f = fakeApi([fakeWin(1)]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile({})], GEOM);
    expect(f.of('place')).toEqual([]);
    f.wins.push(fakeWin(2));
    m.tick();
    expect(f.of('place').map((c) => c[1])).toEqual([2n]);
  });

  it('窓を 1 つしか持たないアプリ: 新しい窓が出ず、既存の窓が前面に来たらそれを貼る', () => {
    const f = fakeApi([fakeWin(1)]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile({})], GEOM);
    f.setForeground(H);
    t.advance(1999);
    m.tick();
    expect(t.lastState()).toEqual({ c: 'starting' });
    t.advance(1);
    m.tick();
    expect(t.lastState()).toEqual({ c: 'docked' });
    expect(t.saved.at(-1)?.[0].original).toEqual({ x: 500, y: 500, width: 320, height: 500 });
  });

  it('前面の既存の窓がほかのグリッドに貼られていれば「別のグリッドに表示中」', () => {
    const f = fakeApi([fakeWin(1)]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile(), calcTile({}, { id: 'd', x: 20 })], GEOM);
    f.setForeground(H);
    t.advance(2000);
    m.tick();
    expect(t.lastState()).toEqual({ c: 'docked', d: 'taken' });
    // その後の確認や更新で、起動を繰り返さない
    m.tick();
    m.tick();
    m.update([calcTile(), calcTile({}, { id: 'd', x: 20 })], GEOM);
    expect(t.d.launch).toHaveBeenCalledTimes(1);
  });

  it('15 秒待っても窓が出なければ「表示できませんでした」', () => {
    const f = fakeApi([]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile({})], GEOM);
    t.advance(14999);
    m.tick();
    expect(t.lastState()).toEqual({ c: 'starting' });
    t.advance(1);
    m.tick();
    expect(t.emits.at(-1)).toEqual({ states: { c: 'failed' }, notice: '電卓の窓が見つかりませんでした' });
    m.update([calcTile({})], GEOM);
    expect(t.d.launch).toHaveBeenCalledTimes(1);
  });

  it('起動に失敗したら理由を知らせる', async () => {
    const f = fakeApi([]);
    const t = deps(f.api);
    t.d.launch = async () => ({ ok: false, error: 'x' });
    const m = new DockManager(t.d);
    m.update([calcTile({})], GEOM);
    await settle();
    expect(t.emits.at(-1)).toEqual({ states: { c: 'failed' }, notice: '電卓を起動できませんでした: x' });
  });

  it('使う窓を選んでいれば起動しない。見つからなければ「窓が見つかりません」', () => {
    const f = fakeApi([fakeWin(1, { title: 'メモ2' })]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile({ window: 'メモ1' })], GEOM);
    expect(t.d.launch).not.toHaveBeenCalled();
    expect(t.lastState()).toEqual({ c: 'missing' });
    f.wins.push(fakeWin(2, { title: 'メモ1' }));
    m.tick();
    expect(t.lastState()).toEqual({ c: 'docked' });
  });

  it('閉じられたグリッドは起動しない。「開く」で閉じた印を外して起動する', async () => {
    const f = fakeApi([]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile({ closed: true })], GEOM);
    expect(t.d.launch).not.toHaveBeenCalled();
    expect(t.lastState()).toEqual({ c: 'closed' });
    await expect(m.focusTile('c')).resolves.toEqual({ ok: true, focused: false });
    expect(t.d.setClosed).toHaveBeenCalledWith('c', false);
    expect(t.d.launch).toHaveBeenCalledTimes(1);
    expect(t.lastState()).toEqual({ c: 'starting' });
  });

  it('「表示できませんでした」も「開く」でやり直す', async () => {
    const f = fakeApi([]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile({})], GEOM);
    t.advance(15000);
    m.tick();
    await m.focusTile('c');
    expect(t.d.launch).toHaveBeenCalledTimes(2);
    expect(t.lastState()).toEqual({ c: 'starting' });
  });

  it('パネルが最小化・ブロック中は起動せず、戻ったときに起動する', () => {
    const f = fakeApi([]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.setBlocked(true);
    m.update([calcTile({})], { ...GEOM, minimized: true });
    expect(t.d.launch).not.toHaveBeenCalled();
    m.onRestore();
    expect(t.d.launch).not.toHaveBeenCalled();
    m.setBlocked(false);
    expect(t.d.launch).toHaveBeenCalledTimes(1);
  });

  it('choices: 使う窓の一覧（同じタイトルは 1 つ）', () => {
    const f = fakeApi([fakeWin(1, { title: 'メモ1' }), fakeWin(2, { title: 'メモ1' }), fakeWin(3, { title: 'メモ2' }), fakeWin(4, { title: '別', exe: 'C:\\x.exe' })]);
    const m = new DockManager(deps(f.api).d);
    expect(m.choices({ kind: 'system', presetId: 'calc' })).toEqual([{ title: 'メモ1' }, { title: 'メモ2' }]);
    expect(m.choices({ kind: 'url', url: 'https://a.b' })).toEqual([]);
  });
});

describe('DockManager: 最終レビューの修正', () => {
  it('応答なしのアプリの窓には触らない（パネルが固まらないように）', () => {
    const f = fakeApi([fakeWin(1)]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile()], GEOM);
    f.wins[0].hung = true;
    f.clear();
    m.update([calcTile()], { ...GEOM, bounds: { ...GEOM.bounds, x: 200 } });
    m.onPanelFocus();
    m.setBlocked(true);
    m.setBlocked(false);
    m.onMinimize();
    m.onRestore();
    m.tick();
    expect(f.calls).toEqual([]);
    expect(m.states()).toEqual({ c: 'docked' });
  });

  it('応答が戻ったら、止まっていた間にパネルが動いた分をグリッドの位置に置き直す', () => {
    const f = fakeApi([fakeWin(1)]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile()], GEOM);
    f.wins[0].hung = true;
    m.update([calcTile()], { ...GEOM, bounds: { ...GEOM.bounds, x: 200 } });
    f.wins[0].hung = false;
    f.clear();
    m.tick();
    expect(f.of('place')).toEqual([['place', H, { ...PLACED, x: PLACED.x + 100 }]]);
  });

  it('利用者が窓をドラッグしている最中は、グリッドに戻さない（手を離した後に戻す）', () => {
    const f = fakeApi([fakeWin(1)]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile()], GEOM);
    f.wins[0].rect = { ...f.wins[0].rect, x: 900 };
    f.wins[0].moving = true;
    f.clear();
    m.tick();
    expect(f.of('place')).toEqual([]);
    f.wins[0].moving = false;
    m.tick();
    expect(f.of('place')).toEqual([['place', H, PLACED]]);
  });

  it('普通に終了しても、新しく開いた窓の記録は残し、次の起動で同じ窓を貼り直す（2 つ目を起動しない）', () => {
    const f = fakeApi([]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    const tile = calcTile({});
    m.update([tile], GEOM);
    f.wins.push(fakeWin(5));
    t.advance(500);
    m.tick();
    expect(m.states()).toEqual({ c: 'docked' });
    m.releaseAll();
    expect(t.saved.at(-1)).toEqual([{ tileId: 'c', hwnd: '5', pid: 5, original: null }]);

    const t2 = deps(f.api, t.saved.at(-1));
    const m2 = new DockManager(t2.d);
    m2.update([tile], GEOM);
    expect(t2.d.launch).not.toHaveBeenCalled();
    expect(m2.states()).toEqual({ c: 'docked' });
  });

  it('終了時、元の位置に戻した既存の窓の記録は残さない', () => {
    const f = fakeApi([fakeWin(1)]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile()], GEOM);
    m.releaseAll();
    expect(t.saved.at(-1)).toEqual([]);
  });

  it('「開く」: 選んだタイトルの窓がないときは、アプリを起動してその窓を待つ', async () => {
    const f = fakeApi([]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    const tile = calcTile({ window: '買い物リスト' });
    m.update([tile], GEOM);
    expect(m.states()).toEqual({ c: 'missing' });
    expect(t.d.launch).not.toHaveBeenCalled();
    await m.focusTile('c');
    expect(t.d.launch).toHaveBeenCalledTimes(1);
    expect(m.states()).toEqual({ c: 'starting' });
    // 別のタイトルの新しい窓は使わない
    f.wins.push(fakeWin(6, { title: '会議メモ' }));
    t.advance(3000);
    m.tick();
    expect(m.states()).toEqual({ c: 'starting' });
    f.wins.push(fakeWin(7, { title: '買い物リスト' }));
    m.tick();
    expect(m.states()).toEqual({ c: 'docked' });
  });

  it('「開く」: 選んだタイトルの窓が 15 秒たっても出なければ「窓が見つかりません」に戻して知らせる', async () => {
    const f = fakeApi([]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile({ window: '買い物リスト' })], GEOM);
    await m.focusTile('c');
    t.advance(15000);
    m.tick();
    expect(m.states()).toEqual({ c: 'missing' });
    expect(t.emits.at(-1)?.notice).toBe('電卓の窓が見つかりませんでした');
    // 自動では起動し直さない
    m.tick();
    expect(t.d.launch).toHaveBeenCalledTimes(1);
  });

  it('起動して待っている間にホットキーや「開く」を押しても、もう一度起動しない', async () => {
    const f = fakeApi([]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile({})], GEOM);
    expect(t.d.launch).toHaveBeenCalledTimes(1);
    await m.focusTile('c');
    expect(t.d.launch).toHaveBeenCalledTimes(1);
    expect(m.states()).toEqual({ c: 'starting' });
  });

  it('パネルを動かすたびに、見つからない窓を探し直さない（探すのは 1 秒ごとの確認だけ）', () => {
    const f = fakeApi([]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile({ window: '買い物リスト' })], GEOM);
    const before = f.listed();
    for (let x = 0; x < 20; x++) m.update([calcTile({ window: '買い物リスト' })], { ...GEOM, bounds: { ...GEOM.bounds, x } });
    expect(f.listed()).toBe(before);
    m.tick();
    expect(f.listed()).toBe(before + 1);
  });
});

describe('DockManager: アプリの最小の大きさ（グリッドからはみ出さない）', () => {
  /** 最小 320×500 の電卓（見える枠は 306×493） */
  const big = () => fakeWin(1, {}, { min: { width: 320, height: 500 } });

  it('貼り付けるとき、グリッドの左上に 1×1 で置いて最小の見える枠を測り、DIP で知らせる', () => {
    const f = fakeApi([big()]);
    const t = deps(f.api);
    new DockManager(t.d).update([calcTile()], GEOM);
    expect(f.measures()).toEqual([['place', H, { x: WANT.x, y: WANT.y, width: 1, height: 1 }]]);
    expect(t.d.setMin).toHaveBeenCalledWith('c', { width: 306, height: 493 });
  });

  it('縮小表示（zoom 0.5）でも、知らせる値は縮小率に左右されない（DIP）', () => {
    const f = fakeApi([big()]);
    const t = deps(f.api);
    new DockManager(t.d).update([calcTile()], { ...GEOM, bounds: { ...GEOM.bounds, width: 480, height: 469 }, zoom: 0.5 });
    expect(t.d.setMin).toHaveBeenCalledWith('c', { width: 306, height: 493 });
  });

  it('表示倍率の違うモニターへ動かしたら、そのモニターの倍率で入るかを判断する', () => {
    const f = fakeApi([big()]);
    const t = deps(f.api);
    const scaled = (k: number) => (r: { x: number; y: number; width: number; height: number }) => ({ x: Math.round(r.x * k), y: Math.round(r.y * k), width: Math.round(r.width * k), height: Math.round(r.height * k) });
    t.d.toScreen = scaled(1.5);
    const m = new DockManager(t.d);
    // 150% で測った最小の見える枠 306×493 px = 204×329 DIP。20×30 のグリッドは 150% で 321×494 px → 入る
    m.update([calcTile({ window: '電卓' }, { h: 30 })], GEOM);
    expect(t.lastState()).toEqual({ c: 'docked' });
    // 100% のモニターへ。アプリの最小も 100% の大きさ（218×336 px の窓 = 見える枠 204×329）になる。グリッドは 214×329 px → 入る
    t.d.toScreen = scaled(1);
    f.wins[0].min = { width: 218, height: 336 };
    m.update([calcTile({ window: '電卓' }, { h: 30 })], { ...GEOM, bounds: { ...GEOM.bounds, x: 2000 } });
    expect(t.lastState()).toEqual({ c: 'docked' });
  });

  it('測った直後に本体がグリッドを広げたら、広げたグリッドにそのまま置く（いったん隠して戻すことはしない）', () => {
    const f = fakeApi([big()]);
    const t = deps(f.api);
    t.d.setMin = vi.fn(() => calcTile({ window: '電卓', min: { width: 306, height: 493 } }, { w: 28, h: 45 }));
    new DockManager(t.d).update([calcTile()], GEOM);
    expect(f.of('minimize')).toEqual([]);
    expect(f.of('place')).toHaveLength(1);
    expect(t.lastState()).toEqual({ c: 'docked' });
  });

  it('表示倍率 150%（DIP の 1.5 倍の画素）では、1.5 で割る', () => {
    const f = fakeApi([big()]);
    const t = deps(f.api);
    t.d.toScreen = (r) => ({ x: Math.round(r.x * 1.5), y: Math.round(r.y * 1.5), width: Math.round(r.width * 1.5), height: Math.round(r.height * 1.5) });
    new DockManager(t.d).update([calcTile()], GEOM);
    expect(t.d.setMin).toHaveBeenCalledWith('c', { width: 204, height: 329 });
  });

  it('最小より小さいグリッドには置かず、窓を隠して「入りきりません」（nospace）にする', () => {
    const f = fakeApi([big()]);
    const t = deps(f.api);
    new DockManager(t.d).update([calcTile()], GEOM);
    expect(f.of('place')).toEqual([]);
    expect(f.of('minimize')).toEqual([['minimize', H]]);
    expect(f.of('raise')).toEqual([]);
    expect(t.lastState()).toEqual({ c: 'nospace' });
  });

  it('グリッドが広がったら、窓を戻して貼り付ける', () => {
    const f = fakeApi([big()]);
    const t = deps(f.api);
    const m = new DockManager(t.d);
    m.update([calcTile()], GEOM);
    f.clear();
    m.update([calcTile({ window: '電卓' }, { w: 40, h: 60 })], GEOM);
    expect(f.calls.map((c) => c[0])).toEqual(['restore', 'place', 'raise']);
    expect(t.lastState()).toEqual({ c: 'docked' });
  });

  it('入りきらない間は、1 秒ごとの確認や復帰で窓を出さない', () => {
    const f = fakeApi([big()]);
    const m = new DockManager(deps(f.api).d);
    m.update([calcTile()], GEOM);
    m.onMinimize();
    f.clear();
    m.onRestore();
    m.tick();
    expect(f.of('restore')).toEqual([]);
    expect(f.of('place')).toEqual([]);
  });

  it('測れないとき（最小の大きさのない窓）は、これまでどおり置く', () => {
    const f = fakeApi([fakeWin(1)]);
    const t = deps(f.api);
    new DockManager(t.d).update([calcTile()], GEOM);
    expect(t.d.setMin).not.toHaveBeenCalled();
    expect(f.of('place')).toEqual([['place', H, PLACED]]);
    expect(t.lastState()).toEqual({ c: 'docked' });
  });

  it('測れなくても、保存してある最小の大きさ（CSS px）より小さいグリッドには置かない', () => {
    const f = fakeApi([fakeWin(1)]);
    const t = deps(f.api);
    new DockManager(t.d).update([calcTile({ window: '電卓', min: { width: 306, height: 493 } })], GEOM);
    expect(f.of('place')).toEqual([]);
    expect(t.lastState()).toEqual({ c: 'nospace' });
  });
});
