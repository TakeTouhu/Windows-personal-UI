import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { PanelApi, PanelEvent } from '../shared/api';
import { IPC } from '../shared/ipc';

const api: PanelApi = {
  getState: () => ipcRenderer.invoke(IPC.getState),
  saveConfig: (config) => ipcRenderer.invoke(IPC.saveConfig, config),
  launch: (tileId) => ipcRenderer.invoke(IPC.launch, tileId),
  minimize: () => ipcRenderer.send(IPC.minimize),
  close: () => ipcRenderer.send(IPC.close),
  listInstalledApps: () => ipcRenderer.invoke(IPC.listApps),
  getTileInfo: (target) => ipcRenderer.invoke(IPC.getTileInfo, target),
  getStats: () => ipcRenderer.invoke(IPC.getStats),
  pickPath: (kind) => ipcRenderer.invoke(IPC.pickPath, kind),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  exportConfig: () => ipcRenderer.invoke(IPC.exportConfig),
  importConfig: () => ipcRenderer.invoke(IPC.importConfig),
  suspendHotkeys: (suspend) => ipcRenderer.send(IPC.suspendHotkeys, suspend),
  setDockBlocked: (blocked) => ipcRenderer.send(IPC.dockBlocked, blocked),
  listDockWindows: (target) => ipcRenderer.invoke(IPC.dockWindows, target),
  onEvent: (cb) => {
    const listener = (_e: unknown, ev: PanelEvent) => cb(ev);
    ipcRenderer.on(IPC.event, listener);
    return () => ipcRenderer.removeListener(IPC.event, listener);
  },
};

contextBridge.exposeInMainWorld('panelApi', api);
