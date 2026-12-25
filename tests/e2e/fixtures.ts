import type { Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ImportResult, PanelApi, PanelEvent } from '../../src/shared/api';
import type { SystemStats } from '../../src/shared/stats';
import type { TargetInfo } from '../../src/shared/tileInfo';
import { expect } from '@playwright/test';
import { DEFAULT_SETTINGS, GRID_H, GRID_W, type Config, type DockState, type HotkeyStatus, type InstalledApp, type LaunchResult, type Settings, type Tile } from '../../src/shared/types';

export interface MockOptions {
  config: Config;
  notice?: string | null;
  hotkeyStatus?: HotkeyStatus;
  launchResult?: LaunchResult;
  saveStatus?: HotkeyStatus;
  apps?: InstalledApp[];
  pickPath?: string | null;
  importResult?: ImportResult | null;
  /** パネルが表示中か（既定 true） */
  visible?: boolean;
  /** 'error' なら書き出しが失敗する（本体側の例外） */
  exportResult?: boolean | 'error';
  /** getStats の答え */
  stats?: SystemStats;
  /** getTileInfo の答え。キーは JSON.stringify(target) */
  tileInfo?: Record<string, TargetInfo>;
  /** listDockWindows の答え（使う窓の一覧） */
  dockWindows?: { title: string }[];
  /** getState の dockStates */
  dockStates?: Record<string, DockState>;
  /** getState の zoom（パネルの縮小率） */
  zoom?: number;
}

/** 本体 API のモックを入れてからパネル画面を開く。呼び出しは window.__calls に記録される。 */
export async function openPanel(page: Page, opts: MockOptions): Promise<void> {
  await page.addInitScript((o: MockOptions) => {
    const w = window as unknown as Record<string, unknown>;
    const calls: unknown[][] = [];
    const listeners = new Set<(e: unknown) => void>();
    const rec = (name: string, args: unknown[]) => calls.push([name, ...args]);
    const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
    const ok = { panel: true, failedTileIds: [] };
    w.__calls = calls;
    w.__emit = (e: unknown) => listeners.forEach((l) => l(e));
    w.panelApi = {
      getState: async () => {
        rec('getState', []);
        return { config: clone(o.config), notice: o.notice ?? null, hotkeyStatus: o.hotkeyStatus ?? ok, visible: o.visible ?? true, dockStates: o.dockStates ?? {}, zoom: o.zoom ?? 1 };
      },
      saveConfig: async (c: unknown) => {
        rec('saveConfig', [clone(c)]);
        return o.saveStatus ?? ok;
      },
      launch: async (id: string) => {
        rec('launch', [id]);
        return o.launchResult ?? { ok: true, focused: false };
      },
      minimize: () => rec('minimize', []),
      close: () => rec('close', []),
      listInstalledApps: async () => {
        rec('listInstalledApps', []);
        return o.apps ?? [];
      },
      getStats: async () => {
        rec('getStats', []);
        return o.stats ?? { cpu: 12, memUsed: 8 * 1024 ** 3, memTotal: 16 * 1024 ** 3 };
      },
      getTileInfo: async (t: unknown) => {
        rec('getTileInfo', [t]);
        const key = JSON.stringify(t);
        return (o.tileInfo ?? {})[key] ?? { icon: null, isDir: null, location: null };
      },
      pickPath: async (k: string) => {
        rec('pickPath', [k]);
        return o.pickPath ?? null;
      },
      getPathForFile: (f: File) => 'C:\\dropped\\' + f.name,
      exportConfig: async () => {
        rec('exportConfig', []);
        if (o.exportResult === 'error') throw new Error('EACCES');
        return o.exportResult ?? true;
      },
      importConfig: async () => {
        rec('importConfig', []);
        return o.importResult === undefined ? null : o.importResult;
      },
      suspendHotkeys: (b: boolean) => rec('suspendHotkeys', [b]),
      setDockBlocked: (b: boolean) => rec('setDockBlocked', [b]),
      listDockWindows: async (t: unknown) => {
        rec('listDockWindows', [t]);
        return o.dockWindows ?? [];
      },
      onEvent: (cb: (e: unknown) => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    };
  }, opts);
  await page.goto(pathToFileURL(path.resolve('dist/renderer/index.html')).href);
  // 設定の読み込みが終わり、パネルが操作できる状態になるまで待つ
  await page.getByTestId('edit-toggle').waitFor();
}

export async function calls(page: Page, name: keyof PanelApi): Promise<unknown[][]> {
  return page.evaluate(
    (n) => ((window as unknown as { __calls: unknown[][] }).__calls).filter((c) => c[0] === n).map((c) => c.slice(1)),
    name,
  );
}

export async function emit(page: Page, e: PanelEvent): Promise<void> {
  await page.evaluate((ev) => (window as unknown as { __emit: (e: unknown) => void }).__emit(ev), e);
}

export function configWith(tiles: Partial<Tile>[], settings: Partial<Settings> = {}): Config {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    tiles: tiles.map((t, i) => ({
      id: `t${i}`,
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      label: 'テスト',
      trigger: 'double',
      hotkey: null,
      target: { kind: 'system', presetId: 'calc' },
      ...t,
    })),
  };
}

export async function enterEdit(page: Page): Promise<void> {
  await page.getByTestId('edit-toggle').click();
  await page.getByTestId('edit-banner').waitFor();
}

/** グリッドの目盛りとページの座標の換算（パネルの位置と 1 目盛りの px） */
export interface GridGeom {
  u: number;
  pt(x: number, y: number): [number, number];
  box(x: number, y: number, w: number, h: number): { x: number; y: number; width: number; height: number };
}

export async function grid(page: Page): Promise<GridGeom> {
  const b = (await page.getByTestId('panel').boundingBox())!;
  const u = b.width / GRID_W;
  const uy = b.height / GRID_H;
  return {
    u,
    pt: (x, y) => [b.x + x * u, b.y + y * uy],
    box: (x, y, w, h) => ({ x: b.x + x * u, y: b.y + y * uy, width: w * u, height: h * uy }),
  };
}

/** 要素の位置と大きさが、目盛りから計算した値と（小数の誤差を除いて）同じか */
export async function expectBox(page: Page, selector: string, want: { x: number; y: number; width: number; height: number }): Promise<void> {
  const got = (await page.locator(selector).first().boundingBox())!;
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(got[k], k).toBeCloseTo(want[k], 0);
}

export async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move(to[0], to[1], { steps: 5 });
  await page.mouse.up();
}

export async function lastSavedOrNull(page: Page): Promise<Config | null> {
  const saved = await calls(page, 'saveConfig');
  return saved.length ? (saved[saved.length - 1][0] as Config) : null;
}

export async function lastSaved(page: Page): Promise<Config> {
  const c = await lastSavedOrNull(page);
  if (!c) throw new Error('saveConfig was never called');
  return c;
}

/** パネル上の指定位置にファイルをドロップする（DataTransfer に File を入れて drop を送る） */
export async function dropFile(page: Page, at: [number, number], fileName: string): Promise<void> {
  await page.evaluate(
    ([x, y, name]) => {
      const dt = new DataTransfer();
      dt.items.add(new File(['x'], name, { type: 'text/plain' }));
      const target = document.elementFromPoint(x, y)!;
      for (const type of ['dragenter', 'dragover', 'drop']) {
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }));
      }
    },
    [at[0], at[1], fileName] as const,
  );
}

/** 編集モードでグリッドをダブルクリックし、登録ダイアログを開く。extraTiles は同じパネルに置くほかのグリッド。 */
export async function openDialog(
  page: Page,
  tile: Partial<Tile>,
  opts: Partial<MockOptions> & { extraTiles?: Partial<Tile>[] } = {},
): Promise<void> {
  const { extraTiles = [], config, ...rest } = opts;
  const id = tile.id ?? 't0';
  await openPanel(page, { config: config ?? configWith([{ ...tile, id }, ...extraTiles]), ...rest });
  await enterEdit(page);
  await page.locator(`[data-tile-id="${id}"]`).dblclick();
  await page.getByTestId('tile-dialog').waitFor();
}
