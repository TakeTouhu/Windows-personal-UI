import type { SystemStats } from './stats';
import type { TargetInfo } from './tileInfo';
import type { Config, HotkeyStatus, InstalledApp, LaunchResult, Target } from './types';

export type ImportResult = { ok: true; config: Config; dropped: number } | { ok: false; error: string };

export type PanelEvent =
  | { type: 'shown' }
  | { type: 'hidden' }
  /** ドラッグでウィンドウの大きさが変わった（本体は保存済み） */
  | { type: 'panel-size'; panelSize: number };

export interface AppState {
  config: Config;
  notice: string | null;
  hotkeyStatus: HotkeyStatus;
  /** 今パネルが見えているか（最小化されていなければ true） */
  visible: boolean;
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
  onEvent(cb: (e: PanelEvent) => void): () => void;
}
