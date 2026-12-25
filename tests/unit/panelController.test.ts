import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

const BIG = { x: 0, y: 0, width: 4000, height: 3000 };
/** 作業領域（テストごとに変えられる） */
const AREA = { wa: BIG };
vi.mock('electron', () => ({
  BrowserWindow: class {},
  screen: {
    getDisplayMatching: () => ({ workArea: AREA.wa }),
    getAllDisplays: () => [{ workArea: AREA.wa }],
    getDisplayNearestPoint: () => ({ workArea: AREA.wa }),
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
  },
}));

const { PanelController } = await import('../../src/main/panelWindow');

/** BrowserWindow の代わり: イベントと webContents.send だけを持つ */
function fakeWindow() {
  const win = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    webContents: { send: vi.fn(), isDestroyed: () => false },
  });
  return win;
}

describe('PanelController: 画面に「見えている／隠れている」を知らせる', () => {
  it('最初に表示したときも shown を送る（起動直後の問い合わせが表示より先だった場合のため）', () => {
    const win = fakeWindow();
    new PanelController(win as never);
    win.emit('show');
    expect(win.webContents.send.mock.calls.map((c) => c[1])).toEqual([{ type: 'shown' }]);
  });

  it('最小化で hidden、復帰で shown、隠したときも hidden', () => {
    const win = fakeWindow();
    new PanelController(win as never);
    win.emit('minimize');
    win.emit('restore');
    win.emit('hide');
    expect(win.webContents.send.mock.calls.map((c) => c[1])).toEqual([{ type: 'hidden' }, { type: 'shown' }, { type: 'hidden' }]);
  });
});

/** 大きさを変えられる偽の窓 */
function sizedWindow(zoom = 1) {
  let bounds = { x: 100, y: 50, width: 960, height: 938 };
  const win = Object.assign(fakeWindow(), {
    getBounds: () => bounds,
    setBounds: vi.fn((b: typeof bounds) => (bounds = b)),
    setResizable: vi.fn(),
    setMinimumSize: vi.fn(),
    setMaximumSize: vi.fn(),
    isAlwaysOnTop: () => false,
    setAlwaysOnTop: vi.fn(),
    isMinimized: () => false,
  });
  let z = zoom;
  const webContents = Object.assign(win.webContents, { getZoomFactor: () => z, setZoomFactor: vi.fn((v: number) => (z = v)) });
  return Object.assign(win, { webContents });
}

describe('PanelController: ドラッグでの大きさ変更（縦横自由）', () => {
  it('ドラッグは Windows に任せる（4:3 に直さない）', () => {
    const win = sizedWindow();
    new PanelController(win as never);
    const e = { preventDefault: vi.fn() };
    win.emit('will-resize', e, { x: 100, y: 50, width: 1200, height: 600 }, { edge: 'bottom-right' });
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(win.setBounds).not.toHaveBeenCalled();
  });

  it('ドラッグを終えたら、そのときの幅・高さと位置を知らせる。縮小表示だったパネルも、画面に入れば等倍に戻す', () => {
    const win = sizedWindow(0.8);
    const c = new PanelController(win as never);
    const cb = vi.fn();
    c.onResized(cb);
    win.emit('will-resize', { preventDefault: vi.fn() }, { x: 100, y: 50, width: 1000, height: 600 }, { edge: 'right' });
    win.setBounds({ x: 100, y: 50, width: 1000, height: 600 });
    win.emit('resized');
    expect(win.webContents.setZoomFactor).toHaveBeenCalledWith(1);
    expect(cb).toHaveBeenCalledWith({ panelSize: 1000, panelHeight: 600, position: { x: 100, y: 50 } });
  });

  it('ドラッグを終えたあとに設定を反映しても、大きさが変わらない（縮小表示の画面でも）', () => {
    AREA.wa = { x: 0, y: 0, width: 1366, height: 728 };
    try {
      const win = sizedWindow(0.776);
      const c = new PanelController(win as never);
      let saved: { panelSize: number; panelHeight: number } | null = null;
      c.onResized((r) => (saved = r));
      win.emit('will-resize', { preventDefault: vi.fn() }, { x: 100, y: 50, width: 745, height: 600 }, { edge: 'bottom' });
      win.setBounds({ x: 100, y: 50, width: 745, height: 600 });
      win.emit('resized');
      const after = win.getBounds();
      c.apply({ panelHotkey: 'Control+Alt+Space', ...saved!, alwaysOnTop: false, launchAtLogin: false, windowPosition: null });
      expect(win.getBounds()).toEqual(after);
      expect(after).toMatchObject({ width: 745, height: 600 });
    } finally {
      AREA.wa = BIG;
    }
  });

  it('ドラッグでタスクバーの下（作業領域の外）まで伸ばしたら、離したときに内側へ戻す', () => {
    AREA.wa = { x: 0, y: 0, width: 1366, height: 728 };
    try {
      const win = sizedWindow();
      const c = new PanelController(win as never);
      const cb = vi.fn();
      c.onResized(cb);
      win.emit('will-resize', { preventDefault: vi.fn() }, { x: 100, y: 50, width: 1000, height: 700 }, { edge: 'bottom' });
      win.setBounds({ x: 100, y: 50, width: 1000, height: 700 });
      win.emit('resized');
      expect(win.getBounds()).toEqual({ x: 100, y: 28, width: 1000, height: 700 });
      expect(cb).toHaveBeenCalledWith({ panelSize: 1000, panelHeight: 700, position: { x: 100, y: 28 } });
    } finally {
      AREA.wa = BIG;
    }
  });

  it('設定の反映: 大きさの制限を先に変えてから大きさを変える（古い制限で大きさが止められないように）', () => {
    const win = sizedWindow();
    const c = new PanelController(win as never);
    c.apply({ panelHotkey: 'Control+Alt+Space', panelSize: 1400, panelHeight: 700, alwaysOnTop: false, launchAtLogin: false, windowPosition: null });
    expect(win.setMinimumSize.mock.invocationCallOrder[0]).toBeLessThan(win.setBounds.mock.invocationCallOrder[0]);
  });

  it('resized が来なくても、ドラッグが止まって少し経てば知らせる', () => {
    vi.useFakeTimers();
    const win = sizedWindow();
    const c = new PanelController(win as never);
    const cb = vi.fn();
    c.onResized(cb);
    win.emit('will-resize', { preventDefault: vi.fn() }, { x: 100, y: 50, width: 1100, height: 900 }, { edge: 'right' });
    vi.advanceTimersByTime(499);
    expect(cb).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(cb).toHaveBeenCalledTimes(1);
    win.emit('resized');
    expect(cb).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('ドラッグせずに来た resized は知らせない', () => {
    const win = sizedWindow();
    const c = new PanelController(win as never);
    const cb = vi.fn();
    c.onResized(cb);
    win.emit('resized');
    expect(cb).not.toHaveBeenCalled();
  });

  it('設定の反映: 幅と高さをそのまま使い、ドラッグできる最小・最大の大きさを決める', () => {
    const win = sizedWindow();
    const c = new PanelController(win as never);
    c.apply({ panelHotkey: 'Control+Alt+Space', panelSize: 1400, panelHeight: 700, alwaysOnTop: false, launchAtLogin: false, windowPosition: null });
    expect(win.setBounds).toHaveBeenCalledWith({ x: 100, y: 50, width: 1400, height: 700 });
    expect(win.setMinimumSize).toHaveBeenLastCalledWith(720, 480);
    expect(win.setMaximumSize).toHaveBeenLastCalledWith(2560, 1600);
    expect(win.setResizable).not.toHaveBeenCalledWith(false);
  });
});

describe('PanelController: パネル用ホットキー', () => {
  function toggleWindow(state: { focused: boolean }) {
    return Object.assign(sizedWindow(), {
      isVisible: () => true,
      isFocused: () => state.focused,
      restore: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      minimize: vi.fn(),
    });
  }
  it('貼り付けた窓が前面なら、パネルが前面にあるとみなして最小化する', () => {
    const win = toggleWindow({ focused: false });
    const c = new PanelController(win as never);
    c.toggle(() => true);
    expect(win.minimize).toHaveBeenCalled();
  });
  it('ほかのアプリが前面なら、手前に出す', () => {
    const win = toggleWindow({ focused: false });
    const c = new PanelController(win as never);
    c.toggle(() => false);
    expect(win.minimize).not.toHaveBeenCalled();
    expect(win.focus).toHaveBeenCalled();
  });
});
