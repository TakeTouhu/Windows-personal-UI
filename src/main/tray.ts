import { Menu, nativeImage, Tray } from 'electron';
import path from 'node:path';

export interface TrayHandlers {
  toggle(): void;
  show(): void;
  enterEdit(): void;
  openSettings(): void;
  quit(): void;
}

export function createTray(h: TrayHandlers): Tray {
  const image = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png')).resize({ width: 16, height: 16 });
  const tray = new Tray(image);
  tray.setToolTip('マイパネル');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'パネルを表示', click: () => h.show() },
      { label: '編集モード', click: () => h.enterEdit() },
      { label: '設定', click: () => h.openSettings() },
      { type: 'separator' },
      { label: '終了', click: () => h.quit() },
    ]),
  );
  tray.on('double-click', () => h.toggle());
  return tray;
}
