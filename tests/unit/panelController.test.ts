import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ BrowserWindow: class {}, screen: {} }));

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
