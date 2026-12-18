import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import type { PanelEvent } from '../shared/api';
import { IPC } from '../shared/ipc';
import type { Settings } from '../shared/types';

export function createPanelWindow(size: number): BrowserWindow {
  const win = new BrowserWindow({
    width: size,
    height: size,
    frame: false,
    transparent: true,
    resizable: false,
    show: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    fullscreenable: false,
    maximizable: false,
    minimizable: false,
    title: 'マイパネル',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // ファイルのドロップやリンクで、パネルの画面が別のページに切り替わらないようにする
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  return win;
}

/** パネルの表示・非表示と、外クリックで隠す条件を管理する */
export class PanelController {
  private editing = false;
  private dialogDepth = 0;

  constructor(
    private readonly win: BrowserWindow,
    private readonly getSettings: () => Settings,
  ) {
    win.on('blur', () => {
      if (this.getSettings().hideOnBlur && !this.editing && this.dialogDepth === 0) this.hide();
    });
  }

  show(): void {
    const size = this.getSettings().panelSize;
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    this.setBounds(size, {
      x: Math.round(workArea.x + (workArea.width - size) / 2),
      y: Math.round(workArea.y + (workArea.height - size) / 2),
    });
    this.win.show();
    this.win.focus();
    this.send({ type: 'shown' });
  }

  hide(): void {
    if (this.win.isVisible()) this.win.hide();
  }

  toggle(): void {
    if (this.win.isVisible()) this.hide();
    else this.show();
  }

  setSize(px: number): void {
    const b = this.win.getBounds();
    if (b.width === px && b.height === px) return;
    this.setBounds(px, {
      x: Math.round(b.x + (b.width - px) / 2),
      y: Math.round(b.y + (b.height - px) / 2),
    });
  }

  setEditing(editing: boolean): void {
    this.editing = editing;
  }

  /** ネイティブのダイアログを出している間は、外クリック扱いで隠さない */
  async withDialog<T>(fn: () => Promise<T>): Promise<T> {
    this.dialogDepth++;
    try {
      return await fn();
    } finally {
      this.dialogDepth--;
    }
  }

  send(e: PanelEvent): void {
    if (!this.win.isDestroyed()) this.win.webContents.send(IPC.event, e);
  }

  private setBounds(size: number, pos: { x: number; y: number }): void {
    // サイズ変更不可のウィンドウは OS によって setBounds が効かないため、一時的に許可する
    this.win.setResizable(true);
    this.win.setBounds({ ...pos, width: size, height: size });
    this.win.setResizable(false);
  }
}
