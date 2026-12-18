import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import type { PanelEvent } from '../shared/api';
import { IPC } from '../shared/ipc';
import { panelBounds, type Box } from './panelGeometry';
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
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    this.setBounds(panelBounds(this.getSettings().panelSize, workArea));
    this.win.show();
    this.win.focus();
    this.send({ type: 'shown' });
  }

  hide(): void {
    if (!this.win.isVisible()) return;
    this.win.hide();
    this.send({ type: 'hidden' });
  }

  toggle(): void {
    if (this.win.isVisible()) this.hide();
    else this.show();
  }

  setSize(px: number): void {
    const b = this.win.getBounds();
    const next = panelBounds(px, screen.getDisplayMatching(b).workArea, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
    if (next.x === b.x && next.y === b.y && next.width === b.width && next.height === b.height) return;
    this.setBounds(next);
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

  private setBounds(bounds: Box): void {
    // サイズ変更不可のウィンドウは OS によって setBounds が効かないため、一時的に許可する
    this.win.setResizable(true);
    this.win.setBounds(bounds);
    this.win.setResizable(false);
  }
}
