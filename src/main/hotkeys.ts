import type { Config, HotkeyStatus } from '../shared/types';

/** globalShortcut を差し替え可能にするための最小インターフェース */
export interface HotkeyRegistrar {
  register(acc: string, cb: () => void): boolean;
  unregisterAll(): void;
}

export interface HotkeyHandlers {
  togglePanel(): void;
  launchTile(id: string): void;
}

export function applyHotkeys(reg: HotkeyRegistrar, config: Config, handlers: HotkeyHandlers): HotkeyStatus {
  reg.unregisterAll();
  const panel = safeRegister(reg, config.settings.panelHotkey, () => handlers.togglePanel());
  const failedTileIds: string[] = [];
  for (const tile of config.tiles) {
    if (!tile.hotkey) continue;
    const id = tile.id;
    if (!safeRegister(reg, tile.hotkey, () => handlers.launchTile(id))) failedTileIds.push(id);
  }
  return { panel, failedTileIds };
}

/** 不正なアクセラレータ文字列で Electron が例外を投げても失敗として扱う */
function safeRegister(reg: HotkeyRegistrar, acc: string, cb: () => void): boolean {
  try {
    return reg.register(acc, cb);
  } catch {
    return false;
  }
}
