import { app, dialog, ipcMain, type BrowserWindow } from 'electron';
import type { AppState, ImportResult } from '../shared/api';
import { parseConfig } from '../shared/config';
import { IPC } from '../shared/ipc';
import type { SystemStats } from '../shared/stats';
import type { TargetInfo } from '../shared/tileInfo';
import type { Config, HotkeyStatus, InstalledApp, LaunchResult, Target } from '../shared/types';
import type { PanelController } from './panelWindow';
import { writeConfigFile } from './store';

export interface IpcContext {
  win: BrowserWindow;
  panel: PanelController;
  getState(): AppState;
  getConfig(): Config;
  applyConfig(config: Config): HotkeyStatus;
  launchTile(id: string): Promise<LaunchResult>;
  listApps(): Promise<InstalledApp[]>;
  tileInfo(target: Target): Promise<TargetInfo>;
  getStats(): SystemStats;
  suspendHotkeys(suspend: boolean): void;
  setDockBlocked(blocked: boolean): void;
  dockWindows(target: Target): { title: string }[];
  /** 読み込むファイルを確かめ、置き換える前の設定の写しを残す */
  prepareImport(file: string): ImportResult;
}

const JSON_FILTER = [{ name: '設定ファイル (JSON)', extensions: ['json'] }];

export function registerIpc(ctx: IpcContext): void {
  ipcMain.handle(IPC.getState, () => ctx.getState());
  ipcMain.handle(IPC.saveConfig, (_e, raw: unknown) => {
    // 画面から来た値も必ず検証してから保存する
    const r = parseConfig(raw);
    if (!r.ok) throw new Error(r.error);
    return ctx.applyConfig(r.config);
  });
  ipcMain.handle(IPC.launch, (_e, id: string) => ctx.launchTile(id));
  ipcMain.on(IPC.minimize, () => ctx.panel.minimize());
  ipcMain.on(IPC.close, () => app.quit());
  ipcMain.on(IPC.suspendHotkeys, (_e, suspend: boolean) => ctx.suspendHotkeys(!!suspend));
  ipcMain.on(IPC.dockBlocked, (_e, blocked: boolean) => ctx.setDockBlocked(!!blocked));
  ipcMain.handle(IPC.dockWindows, (_e, target: Target) => ctx.dockWindows(target));
  ipcMain.handle(IPC.listApps, () => ctx.listApps());
  ipcMain.handle(IPC.getTileInfo, (_e, target: Target) => ctx.tileInfo(target));
  ipcMain.handle(IPC.getStats, () => ctx.getStats());

  ipcMain.handle(IPC.pickPath, async (_e, kind: 'file' | 'folder') => {
    const r = await dialog.showOpenDialog(ctx.win, { properties: [kind === 'folder' ? 'openDirectory' : 'openFile'] });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });

  ipcMain.handle(IPC.exportConfig, async () => {
    const r = await dialog.showSaveDialog(ctx.win, { defaultPath: 'mypanel-config.json', filters: JSON_FILTER });
    if (r.canceled || !r.filePath) return false;
    writeConfigFile(r.filePath, ctx.getConfig());
    return true;
  });

  ipcMain.handle(IPC.importConfig, async (): Promise<ImportResult | null> => {
    const r = await dialog.showOpenDialog(ctx.win, { properties: ['openFile'], filters: JSON_FILTER });
    if (r.canceled || !r.filePaths[0]) return null;
    return ctx.prepareImport(r.filePaths[0]);
  });
}
