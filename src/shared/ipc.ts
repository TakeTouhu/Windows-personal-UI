export const IPC = {
  getState: 'panel:get-state',
  saveConfig: 'panel:save-config',
  launch: 'panel:launch',
  hide: 'panel:hide',
  setEditing: 'panel:set-editing',
  listApps: 'panel:list-apps',
  getTileInfo: 'panel:get-tile-info',
  pickPath: 'panel:pick-path',
  exportConfig: 'panel:export',
  importConfig: 'panel:import',
  suspendHotkeys: 'panel:suspend-hotkeys',
  event: 'panel:event',
} as const;
