import { app, dialog, globalShortcut, Menu, nativeImage, Notification, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { AppState } from '../shared/api';
import type { Config, HotkeyStatus } from '../shared/types';
import { applyHotkeys, type HotkeyRegistrar } from './hotkeys';
import { createTileInfoResolver } from './icons';
import { shellIconBitmap } from './win/shellIcon';
import { registerIpc } from './ipc';
import { launch, splitArgs, type LaunchDeps } from './launcher';
import { loginItemPath } from './loginItem';
import { createPanelWindow, PanelController } from './panelWindow';
import { ConfigStore } from './store';
import { spawnDetached } from './spawnDetached';
import { createTray } from './tray';
import { focusExistingWindow } from './win/focusWindow';
import { listInstalledApps } from './win/installedApps';
import { shellExecute } from './win/shellExecute';

// テストや持ち運び用に、設定の保存先を環境変数で差し替えられるようにする
if (process.env.LAUNCHER_USER_DATA) app.setPath('userData', process.env.LAUNCHER_USER_DATA);

const launchDeps: LaunchDeps = {
  openPath: (p) => shell.openPath(p),
  openExternal: (u) => shell.openExternal(u),
  // Windows では Explorer と同じ ShellExecuteW。開発用の Linux などでは spawn で代用する
  shellExecute:
    process.platform === 'win32' ? shellExecute : (file, params, cwd) => spawnDetached(file, params ? splitArgs(params) : [], cwd),
  focusExisting: (exe) => focusExistingWindow(exe),
};

const registrar: HotkeyRegistrar = {
  // 同じアプリ内で登録済みのキーは、別のグリッドには割り当てない
  register: (acc, cb) => !globalShortcut.isRegistered(acc) && globalShortcut.register(acc, cb),
  unregisterAll: () => globalShortcut.unregisterAll(),
};

let panel: PanelController | null = null;

const tileInfo = createTileInfoResolver({
  // Windows ではエクスプローラーと同じアイコン。それ以外の OS では使えないので null
  shellIcon: (name, size) => {
    const b = shellIconBitmap(name, size);
    return b ? nativeImage.createFromBitmap(b.bgra, { width: b.width, height: b.height }).toPNG() : null;
  },
  fileIcon: (p) => app.getFileIcon(p, { size: 'large' }).then((i) => (i.isEmpty() ? null : i.toDataURL())),
  stat: (p) => fs.promises.stat(p).then((s) => (s.isDirectory() ? 'dir' : 'file')),
  knownFolder: (name) => app.getPath(name),
  systemRoot: process.env.SystemRoot ?? 'C:\\Windows',
});

function notify(body: string): void {
  if (Notification.isSupported()) new Notification({ title: 'マイパネル', body }).show();
}

function start(): void {
  if (process.platform === 'win32') app.setAppUserModelId('com.mypanel.launcher');
  Menu.setApplicationMenu(null);

  const store = new ConfigStore(app.getPath('userData'));
  const loaded = store.load();
  let config: Config = loaded.config;
  let hotkeyStatus: HotkeyStatus = { panel: true, failedTileIds: [] };

  const win = createPanelWindow(config.settings.panelSize);
  const controller = new PanelController(win, () => config.settings);
  panel = controller;

  const launchTile = async (id: string) => {
    const tile = config.tiles.find((t) => t.id === id);
    if (!tile?.target) return { ok: false as const, error: 'グリッドに何も登録されていません' };
    return launch(tile.target, launchDeps);
  };

  const registerHotkeys = () =>
    applyHotkeys(registrar, config, {
      togglePanel: () => controller.toggle(),
      launchTile: (id) => {
        void launchTile(id).then((r) => {
          if (!r.ok) notify(`起動できませんでした: ${r.error}`);
        });
      },
    });

  const applyLoginItem = () => {
    if (process.platform === 'win32') {
      app.setLoginItemSettings({
        openAtLogin: config.settings.launchAtLogin,
        path: loginItemPath(process.env, process.execPath),
        args: ['--hidden'],
      });
    }
  };

  let appsPromise: ReturnType<typeof listInstalledApps> | null = null;

  registerIpc({
    win,
    panel: controller,
    getState: (): AppState => ({ config, notice: loaded.notice, hotkeyStatus, visible: win.isVisible() }),
    getConfig: () => config,
    applyConfig: (next) => {
      config = next;
      store.save(config);
      controller.setSize(config.settings.panelSize);
      applyLoginItem();
      hotkeyStatus = registerHotkeys();
      return hotkeyStatus;
    },
    launchTile,
    listApps: () => {
      appsPromise ??= listInstalledApps((lnk) => {
        try {
          return shell.readShortcutLink(lnk).target || null;
        } catch {
          return null;
        }
      }).catch(() => {
        appsPromise = null;
        return [];
      });
      return appsPromise;
    },
    tileInfo,
    prepareImport: (file) => store.prepareImport(file),
    suspendHotkeys: (suspend) => {
      if (suspend) globalShortcut.unregisterAll();
      else hotkeyStatus = registerHotkeys();
    },
  });

  hotkeyStatus = registerHotkeys();

  try {
    createTray({
      toggle: () => controller.toggle(),
      show: () => controller.show(),
      enterEdit: () => {
        controller.show();
        controller.send({ type: 'enter-edit' });
      },
      openSettings: () => {
        controller.show();
        controller.send({ type: 'open-settings' });
      },
      quit: () => app.quit(),
    });
  } catch {
    // トレイが使えない環境でも、ホットキーでパネルは呼び出せる
  }

  void win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  if (!process.argv.includes('--hidden')) win.once('ready-to-show', () => controller.show());
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => panel?.show());
  app.on('window-all-closed', () => {
    // トレイに常駐するので、ウィンドウが無くても終了しない
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  void app
    .whenReady()
    .then(start)
    .catch((e: unknown) => {
      // 窓もトレイもないまま残り、二重起動の防止で再起動もできなくなるのを避ける
      dialog.showErrorBox('マイパネルを起動できませんでした', e instanceof Error ? e.message : String(e));
      app.exit(1);
    });
}
