import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import type { PanelEvent } from '../shared/api';
import { IPC } from '../shared/ipc';
import { PANEL_MAX, PANEL_MAX_H, PANEL_MIN, PANEL_MIN_H, type Point, type Settings } from '../shared/types';
import { placeWindow, type Box } from '../shared/windowFit';

/** ウィンドウを動かしてから位置を保存するまでの待ち時間 */
const MOVE_SAVE_DELAY_MS = 500;

/** 保存位置と画面の構成から、ウィンドウの位置・大きさ・縮小率を決める */
function fit(settings: Settings, saved: Point | null): { bounds: Box; zoom: number } {
  return fitSize({ width: settings.panelSize, height: settings.panelHeight }, saved);
}

function fitSize(size: { width: number; height: number }, saved: Point | null): { bounds: Box; zoom: number } {
  const displays = screen.getAllDisplays().map((d) => d.workArea);
  const fallback = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  return placeWindow(size, saved, displays, fallback);
}

const clampTo = (v: number, lo: number, hi: number) => Math.min(Math.max(Math.round(v), lo), hi);

export function createPanelWindow(settings: Settings, icon: string): BrowserWindow {
  const { bounds, zoom } = fit(settings, settings.windowPosition);
  const win = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: false,
    backgroundColor: '#FFFFFF',
    resizable: true,
    minWidth: Math.round(PANEL_MIN * zoom),
    minHeight: Math.round(PANEL_MIN_H * zoom),
    maxWidth: Math.round(PANEL_MAX * zoom),
    maxHeight: Math.round(PANEL_MAX_H * zoom),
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
  /** ドラッグで大きさを変えている最中。ドラッグを終えたら知らせて消す */
  private dragging = false;
  private dragTimer: ReturnType<typeof setTimeout> | null = null;
  private resizedCb: ((r: { panelSize: number; panelHeight: number; position: Point }) => void) | null = null;

  constructor(private readonly win: BrowserWindow) {
    win.on('will-resize', () => this.onWillResize());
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

  /** 設定の「常に手前」と大きさを反映する。位置は今の場所を保つ（はみ出すなら内側へ） */
  apply(settings: Settings): void {
    if (this.win.isAlwaysOnTop() !== settings.alwaysOnTop) this.win.setAlwaysOnTop(settings.alwaysOnTop);
    const cur = this.win.getBounds();
    this.place(fit(settings, { x: cur.x, y: cur.y }));
  }

  /** 位置・大きさ・縮小率を反映する。新しい大きさが古い制限で止められないよう、制限を先に変える */
  private place({ bounds, zoom }: { bounds: Box; zoom: number }): void {
    const cur = this.win.getBounds();
    this.limitSize(zoom);
    if (bounds.width !== cur.width || bounds.height !== cur.height || bounds.x !== cur.x || bounds.y !== cur.y) {
      this.applying = true;
      this.win.setBounds(bounds);
      this.applying = false;
    }
    if (this.win.webContents.getZoomFactor() !== zoom) this.win.webContents.setZoomFactor(zoom);
  }

  /** ドラッグで変えられる大きさ（縮小表示のときは同じ比率で小さく） */
  limitSize(zoom: number): void {
    this.win.setMinimumSize(Math.round(PANEL_MIN * zoom), Math.round(PANEL_MIN_H * zoom));
    this.win.setMaximumSize(Math.round(PANEL_MAX * zoom), Math.round(PANEL_MAX_H * zoom));
  }

  /** ドラッグで大きさを変え終えたら、そのときの幅・高さ（CSS px）と位置を知らせる */
  onResized(cb: (r: { panelSize: number; panelHeight: number; position: Point }) => void): void {
    this.resizedCb = cb;
    this.win.on('resized', () => this.finishDrag());
  }

  /** resized が来ない環境のため、ドラッグが止まって少し経っても終わったとみなす */
  private finishDrag(): void {
    if (this.dragTimer) clearTimeout(this.dragTimer);
    this.dragTimer = null;
    if (!this.dragging || this.win.isDestroyed()) return;
    this.dragging = false;
    // 離したときの大きさを、次に起動したとき・設定を反映したときと同じ計算で決め直す（そのあと大きさが跳ねないように）。
    // 等倍で画面に入れば縮小表示をやめ、作業領域からはみ出していれば内側へ戻す
    const b = this.win.getBounds();
    const size = { width: clampTo(b.width, PANEL_MIN, PANEL_MAX), height: clampTo(b.height, PANEL_MIN_H, PANEL_MAX_H) };
    this.place(fitSize(size, { x: b.x, y: b.y }));
    const a = this.win.getBounds();
    this.resizedCb?.({ panelSize: size.width, panelHeight: size.height, position: { x: a.x, y: a.y } });
  }

  /** 大きさは Windows のドラッグに任せ（最小・最大は limitSize）、止まったら知らせる */
  private onWillResize(): void {
    this.dragging = true;
    if (this.dragTimer) clearTimeout(this.dragTimer);
    this.dragTimer = setTimeout(() => this.finishDrag(), MOVE_SAVE_DELAY_MS);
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
