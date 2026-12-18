/** パネルの目盛り数（60×60）。座標と大きさはすべてこの単位の整数で持つ。 */
export const GRID = 60;
/** グリッドの最小の幅・高さ（目盛り） */
export const MIN_TILE = 3;
/** 吸着が効く距離（目盛り） */
export const SNAP_UNITS = 2;
export const PANEL_MIN = 360;
export const PANEL_MAX = 1000;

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

export const TILE_COLORS = ['slate', 'blue', 'teal', 'green', 'amber', 'orange', 'red', 'purple'] as const;
export type TileColor = (typeof TILE_COLORS)[number];

export type Trigger = 'double' | 'single';

export interface Tile extends Rect {
  id: string;
  label: string;
  color: TileColor;
  trigger: Trigger;
  hotkey: string | null;
  target: Target | null;
}

export interface Settings {
  panelHotkey: string;
  panelSize: number;
  hideOnBlur: boolean;
  hideAfterLaunch: boolean;
  launchAtLogin: boolean;
}

export interface Config {
  version: 1;
  settings: Settings;
  tiles: Tile[];
}

export const DEFAULT_SETTINGS: Settings = {
  panelHotkey: 'Control+Alt+Space',
  panelSize: 600,
  hideOnBlur: true,
  hideAfterLaunch: true,
  launchAtLogin: false,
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
