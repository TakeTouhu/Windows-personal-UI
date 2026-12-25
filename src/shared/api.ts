import type { SystemStats } from './stats';
import type { TargetInfo } from './tileInfo';
import type { Config, DockState, HotkeyStatus, InstalledApp, LaunchResult, Target, Tile } from './types';

export type ImportResult = { ok: true; config: Config; dropped: number } | { ok: false; error: string };

export type PanelEvent =
  | { type: 'shown' }
  | { type: 'hidden' }
  /** ドラッグでウィンドウの大きさが変わった（本体は保存済み） */
  | { type: 'panel-size'; panelSize: number; panelHeight: number }
  /** パネルの縮小率が変わった */
  | { type: 'zoom'; zoom: number }
  /** 本体がグリッドを広げた（貼り付けるアプリが入るように） */
  | { type: 'tiles'; tiles: Tile[] }
  /** パネル上に表示するグリッドの状態（tileId ごと）と、知らせること */
  | { type: 'dock-state'; states: Record<string, DockState>; notice: string | null };

export interface AppState {
  config: Config;
  notice: string | null;
  hotkeyStatus: HotkeyStatus;
  /** 今パネルが見えているか（最小化されていなければ true） */
  visible: boolean;
  /** パネル上に表示するグリッドの今の状態 */
  dockStates: Record<string, DockState>;
  /** パネルの縮小率（画面に入らないときは 1 より小さい） */
  zoom: number;
}

/** preload が window.panelApi として公開する API。画面はこれ以外で本体に触れない。 */
export interface PanelApi {
  getState(): Promise<AppState>;
  saveConfig(config: Config): Promise<HotkeyStatus>;
  launch(tileId: string): Promise<LaunchResult>;
  /** CPU とメモリの使用量（CPU は前回の呼び出しからの使用率） */
  getStats(): Promise<SystemStats>;
  /** パネルのウィンドウを最小化する（タスクバーから戻せる） */
  minimize(): void;
  /** アプリを終了する */
  close(): void;
  listInstalledApps(): Promise<InstalledApp[]>;
  /** 登録先のアイコン（Windows のシェルから）・フォルダーかどうか・実際の場所 */
  getTileInfo(target: Target): Promise<TargetInfo>;
  pickPath(kind: 'file' | 'folder'): Promise<string | null>;
  getPathForFile(file: File): string;
  exportConfig(): Promise<boolean>;
  importConfig(): Promise<ImportResult | null>;
  suspendHotkeys(suspend: boolean): void;
  /** 編集モード・ダイアログ・メニューの間、貼り付けた窓を隠してもらう */
  setDockBlocked(blocked: boolean): void;
  /** 登録ダイアログの「使う窓」: 今開いているそのアプリの窓 */
  listDockWindows(target: Target): Promise<{ title: string }[]>;
  onEvent(cb: (e: PanelEvent) => void): () => void;
}
