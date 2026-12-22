export const IPC = {
  getState: 'panel:get-state',
  saveConfig: 'panel:save-config',
  launch: 'panel:launch',
  minimize: 'panel:minimize',
  close: 'panel:close',
  listApps: 'panel:list-apps',
  getTileInfo: 'panel:get-tile-info',
  pickPath: 'panel:pick-path',
  exportConfig: 'panel:export',
  importConfig: 'panel:import',
  suspendHotkeys: 'panel:suspend-hotkeys',
  event: 'panel:event',
} as const;
