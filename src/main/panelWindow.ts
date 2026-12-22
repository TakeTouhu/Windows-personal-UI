import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import type { PanelEvent } from '../shared/api';
import { IPC } from '../shared/ipc';
import type { Point, Settings } from '../shared/types';
import { placeWindow, resizeToRatio, windowSize, type Box, type ResizeEdge } from '../shared/windowFit';

/** ウィンドウを動かしてから位置を保存するまでの待ち時間 */
const MOVE_SAVE_DELAY_MS = 500;

/** 保存位置と画面の構成から、ウィンドウの位置・大きさ・縮小率を決める */
function fit(settings: Settings, saved: Point | null): { bounds: Box; zoom: number } {
  const displays = screen.getAllDisplays().map((d) => d.workArea);
  const fallback = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  return placeWindow(windowSize(settings.panelSize), saved, displays, fallback);
}

export function createPanelWindow(settings: Settings, icon: string): BrowserWindow {
  const { bounds, zoom } = fit(settings, settings.windowPosition);
  const win = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: false,
    backgroundColor: '#FFFFFF',
    resizable: true,
    show: false,
    skipTaskbar: false,
    alwaysOnTop: settings.alwaysOnTop,
    fullscreenable: false,
    maximizable: false,
    minimizable: true,
    title: 'マイパネル',
    icon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      zoomFactor: zoom,
    },
  });
  // ファイルのドロップやリンクで、パネルの画面が別のページに切り替わらないようにする
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  return win;
}

/** 常に表示するパネルのウィンドウ。最小化・復帰・常に手前・大きさ・位置の記録を受け持つ */
export class PanelController {
  private moveTimer: ReturnType<typeof setTimeout> | null = null;
  private applying = false;
  /** ドラッグ中に決めた横幅。ドラッグを終えたら知らせて消す */
  private dragSize: number | null = null;
  private dragTimer: ReturnType<typeof setTimeout> | null = null;
  private resizedCb: ((r: { panelSize: number; position: Point }) => void) | null = null;

  constructor(private readonly win: BrowserWindow) {
    win.on('will-resize', (e, next, details) => this.onWillResize(e, next, details.edge as ResizeEdge));
    // 画面は起動時にまだ隠れている状態を受け取ることがあるので、最初に表示したときも知らせる
    win.on('show', () => this.send({ type: 'shown' }));
    win.on('hide', () => this.send({ type: 'hidden' }));
    win.on('minimize', () => this.send({ type: 'hidden' }));
    win.on('restore', () => this.send({ type: 'shown' }));
  }

  /** 起動時に表示する。サインイン時の自動起動ではフォーカスを奪わない */
  showAtStartup(focus: boolean): void {
    if (focus) {
      this.win.show();
      this.win.focus();
    } else {
      this.win.showInactive();
    }
  }

  restore(): void {
    if (this.win.isMinimized()) this.win.restore();
    if (!this.win.isVisible()) this.win.show();
    this.win.focus();
  }

  minimize(): void {
    this.win.minimize();
  }

  /**
   * パネル用ホットキー: 最小化中か、ほかのウィンドウが手前なら出す。手前に出ていれば最小化する。
   * extraFocused: パネルの一部とみなす窓（貼り付けた窓）が前面にあるか
   */
  toggle(extraFocused: () => boolean = () => false): void {
    if (this.win.isMinimized() || !this.win.isVisible()) this.restore();
    else if (this.win.isFocused() || extraFocused()) this.minimize();
    else this.restore();
  }

  /** 設定の「常に手前」と横幅を反映する。位置は今の場所を保つ（はみ出すなら内側へ） */
  apply(settings: Settings): void {
    if (this.win.isAlwaysOnTop() !== settings.alwaysOnTop) this.win.setAlwaysOnTop(settings.alwaysOnTop);
    const cur = this.win.getBounds();
    const { bounds, zoom } = fit(settings, { x: cur.x, y: cur.y });
    if (bounds.width !== cur.width || bounds.height !== cur.height || bounds.x !== cur.x || bounds.y !== cur.y) {
      this.applying = true;
      this.win.setBounds(bounds);
      this.applying = false;
    }
    if (this.win.webContents.getZoomFactor() !== zoom) this.win.webContents.setZoomFactor(zoom);
  }

  /** ドラッグで大きさを変え終えたら、そのときの横幅（CSS px）と位置を知らせる */
  onResized(cb: (r: { panelSize: number; position: Point }) => void): void {
    this.resizedCb = cb;
    this.win.on('resized', () => this.finishDrag());
  }

  /** resized が来ない環境のため、ドラッグが止まって少し経っても終わったとみなす */
  private finishDrag(): void {
    if (this.dragTimer) clearTimeout(this.dragTimer);
    this.dragTimer = null;
    if (this.dragSize === null || this.win.isDestroyed()) return;
    const panelSize = this.dragSize;
    this.dragSize = null;
    const b = this.win.getBounds();
    this.resizedCb?.({ panelSize, position: { x: b.x, y: b.y } });
  }

  /** OS が提案した大きさを、4:3・720〜1600px・作業領域に収まる大きさに置き換える */
  private onWillResize(e: { preventDefault(): void }, next: Box, edge: ResizeEdge): void {
    e.preventDefault();
    const cur = this.win.getBounds();
    const workArea = screen.getDisplayMatching(next).workArea;
    const r = resizeToRatio(next, edge, cur, workArea);
    this.dragSize = r.panelSize;
    if (this.dragTimer) clearTimeout(this.dragTimer);
    this.dragTimer = setTimeout(() => this.finishDrag(), MOVE_SAVE_DELAY_MS);
    if (this.win.webContents.getZoomFactor() !== r.zoom) this.win.webContents.setZoomFactor(r.zoom);
    this.win.setBounds(r.bounds);
  }

  /** ユーザーがウィンドウを動かしたら、少し待ってから位置を知らせる */
  onMoved(cb: (p: Point) => void): void {
    this.win.on('moved', () => this.scheduleMoved(cb));
    // Linux など moved が来ない環境もあるので move でも拾う
    this.win.on('move', () => this.scheduleMoved(cb));
  }

  send(e: PanelEvent): void {
    if (!this.win.isDestroyed()) this.win.webContents.send(IPC.event, e);
  }

  private scheduleMoved(cb: (p: Point) => void): void {
    if (this.applying || this.win.isMinimized()) return;
    if (this.moveTimer) clearTimeout(this.moveTimer);
    this.moveTimer = setTimeout(() => {
      this.moveTimer = null;
      if (this.win.isDestroyed() || this.win.isMinimized()) return;
      const b = this.win.getBounds();
      cb({ x: b.x, y: b.y });
    }, MOVE_SAVE_DELAY_MS);
  }
}
