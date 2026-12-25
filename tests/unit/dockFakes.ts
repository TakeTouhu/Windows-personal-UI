import { vi } from 'vitest';
import type { DockDeps, DockRecord, PanelGeom } from '../../src/main/dock';
import type { Hwnd, PxBox, WinApi, WinInfo } from '../../src/main/win/dockWindow';
import type { DockPrefs, Tile } from '../../src/shared/types';

/** 偽の窓: rect は見えない枠を含む矩形。見える枠は左右下に border px 内側 */
export interface FakeWin {
  info: WinInfo;
  rect: PxBox;
  border: number;
  min?: { width: number; height: number };
  failPlace?: boolean;
  /** 応答なし（IsHungAppWindow） */
  hung?: boolean;
  /** 利用者がドラッグで動かしている・大きさを変えている最中 */
  moving?: boolean;
}

export function fakeWin(hwnd: number, over: Partial<WinInfo> = {}, extra: Partial<FakeWin> = {}): FakeWin {
  return {
    info: { hwnd: BigInt(hwnd), pid: hwnd, exe: 'C:\\Apps\\CalculatorApp.exe', aumid: null, title: '電卓', minimized: false, maximized: false, ...over },
    rect: { x: 500, y: 500, width: 320, height: 500 },
    border: 7,
    ...extra,
  };
}

export function fakeApi(wins: FakeWin[]) {
  const calls: unknown[][] = [];
  let fg: Hwnd | null = null;
  const find = (h: Hwnd) => wins.find((w) => w.info.hwnd === h);
  let listed = 0;
  const api: WinApi = {
    list: () => {
      listed++;
      return wins.map((w) => ({ ...w.info }));
    },
    isHung: (h) => !!find(h)?.hung,
    inMoveSize: (h) => !!find(h)?.moving,
    exists: (h) => !!find(h),
    rect: (h) => {
      const w = find(h);
      return w ? { ...w.rect } : null;
    },
    frame: (h) => {
      const w = find(h);
      if (!w) return null;
      const b = w.border;
      return { x: w.rect.x + b, y: w.rect.y, width: w.rect.width - 2 * b, height: w.rect.height - b };
    },
    place: (h, r) => {
      calls.push(['place', h, r]);
      const w = find(h);
      if (!w || w.failPlace) return false;
      w.info.maximized = false;
      w.rect = { x: r.x, y: r.y, width: Math.max(r.width, w.min?.width ?? 0), height: Math.max(r.height, w.min?.height ?? 0) };
      return true;
    },
    raise: (h) => void calls.push(['raise', h]),
    minimize: (h) => {
      calls.push(['minimize', h]);
      const w = find(h);
      if (w) w.info.minimized = true;
    },
    restore: (h) => {
      calls.push(['restore', h]);
      const w = find(h);
      if (w) w.info.minimized = false;
    },
    isMinimized: (h) => !!find(h)?.info.minimized,
    setTopmost: (h, on) => void calls.push(['topmost', h, on]),
    activate: (h) => void calls.push(['activate', h]),
    foreground: () => fg,
  };
  /** 最小の大きさを測るための 1×1 の配置 */
  const isMeasure = (c: unknown[]) => c[0] === 'place' && (c[2] as PxBox).width === 1 && (c[2] as PxBox).height === 1;
  /** name の呼び出し。place は、最小の大きさを測る 1×1 の配置を除く（それは measures() で見る） */
  const of = (name: string) => calls.filter((c) => c[0] === name && !isMeasure(c));
  const measures = () => calls.filter(isMeasure);
  return { api, calls, of, measures, wins, setForeground: (h: Hwnd | null) => (fg = h), clear: () => (calls.length = 0), listed: () => listed };
}

export const GEOM: PanelGeom = { bounds: { x: 100, y: 50, width: 960, height: 938 }, zoom: 1, minimized: false, alwaysOnTop: false };
/** GEOM で 20×20 のグリッド (0,0) の見た目の枠 */
export const WANT = { x: 128, y: 246, width: 214, height: 214 };
/** WANT に見える枠を合わせた窓の矩形（左右下 7px の見えない枠） */
export const PLACED = { x: 121, y: 246, width: 228, height: 221 };

export function calcTile(dock: DockPrefs = { window: '電卓' }, over: Partial<Tile> = {}): Tile {
  return { id: 'c', x: 0, y: 0, w: 20, h: 20, label: '電卓', trigger: 'double', hotkey: null, target: { kind: 'system', presetId: 'calc' }, display: 'dock', dock, ...over };
}

export function deps(api: WinApi, records: DockRecord[] = []) {
  let now = 0;
  const saved: DockRecord[][] = [];
  const emits: { states: Record<string, string>; notice: string | null }[] = [];
  const d: DockDeps = {
    win: api,
    launch: vi.fn(async () => ({ ok: true as const, focused: false })),
    now: () => now,
    toScreen: (r) => r,
    setClosed: vi.fn(),
    setMin: vi.fn(),
    records: { load: () => records, save: (r) => void saved.push(r) },
    emit: (states, notice) => void emits.push({ states: { ...states }, notice }),
  };
  return { d, saved, emits, advance: (ms: number) => (now += ms), lastState: () => emits.at(-1)?.states ?? {} };
}
