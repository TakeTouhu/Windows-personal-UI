/** パネルの目盛り数（横 80 × 縦 60、4:3）。座標と大きさはすべてこの単位の整数で持つ。1 目盛りは正方形。 */
export const GRID_W = 80;
export const GRID_H = 60;
/** すぐ選べるサイズ（目盛り）。1x1 は横 4 マス × 縦 3 マスの 1 マス分 */
export type QuickSize = '1x1' | '2x1' | '2x2';
export const QUICK_SIZES: Record<QuickSize, { w: number; h: number }> = {
  '1x1': { w: 20, h: 20 },
  '2x1': { w: 40, h: 20 },
  '2x2': { w: 40, h: 40 },
};
/** ウィンドウの各部の高さ・余白（CSS px）。画面とウィンドウの大きさの計算で同じ値を使う */
export const HEADER_H = 168;
export const FOOTER_H = 40;
export const GRID_PAD = 20;
/** グリッドの最小の幅・高さ（目盛り） */
export const MIN_TILE = 3;
/** 吸着が効く距離（目盛り） */
export const SNAP_UNITS = 2;
/** パネルの横幅の範囲（CSS px） */
export const PANEL_MIN = 720;
export const PANEL_MAX = 1600;

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Target =
  | { kind: 'app'; appId: string; name: string; lnkPath?: string; exePath?: string }
  | { kind: 'system'; presetId: string }
  | { kind: 'path'; path: string; args?: string }
  | { kind: 'url'; url: string };

export type Trigger = 'double' | 'single';

export interface Tile extends Rect {
  id: string;
  label: string;
  trigger: Trigger;
  hotkey: string | null;
  target: Target | null;
}

export interface Settings {
  panelHotkey: string;
  /** パネルの横幅（CSS px）。高さはグリッドの 4:3 から決まる */
  panelSize: number;
  /** 常に手前に表示 */
  alwaysOnTop: boolean;
  launchAtLogin: boolean;
  /** 最後にウィンドウを置いた位置（画面の座標）。null なら作業領域の中央 */
  windowPosition: Point | null;
}

export interface Config {
  version: 1;
  settings: Settings;
  tiles: Tile[];
}

export const DEFAULT_SETTINGS: Settings = {
  panelHotkey: 'Control+Alt+Space',
  panelSize: 960,
  alwaysOnTop: false,
  launchAtLogin: false,
  windowPosition: null,
};

export interface HotkeyStatus {
  panel: boolean;
  failedTileIds: string[];
}

export type LaunchResult = { ok: true; focused: boolean } | { ok: false; error: string };

export interface InstalledApp {
  name: string;
  appId: string;
  lnkPath?: string;
  exePath?: string;
}
