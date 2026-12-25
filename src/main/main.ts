import { app, dialog, globalShortcut, Menu, nativeImage, Notification, screen, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { AppState } from '../shared/api';
import { displayOf, type Config, type HotkeyStatus } from '../shared/types';
import { applyHotkeys, type HotkeyRegistrar } from './hotkeys';
import { createTileInfoResolver } from './icons';
import { shellIconBitmap } from './win/shellIcon';
import { registerIpc } from './ipc';
import { launch, splitArgs, type LaunchDeps } from './launcher';
import { loginItemPath } from './loginItem';
import { createPanelWindow, PanelController } from './panelWindow';
import { keepMainOwned } from '../shared/windowFit';
import { fitDockTiles } from './dockFit';
import { DOCK_POLL_MS, DockManager, type PanelGeom } from './dock';
import { dockRecordFile } from './dockRecords';
import { loadWinApi } from './win/dockWindow';
import { ConfigStore } from './store';
import { createStatsSampler } from './systemStats';
import { spawnDetached } from './spawnDetached';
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
/** 終了時に貼り付けた窓を元に戻すため */
let releaseDocked: () => void = () => {};

/** サインイン時の自動起動で付ける引数 */
const STARTUP_ARG = '--startup';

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

  const win = createPanelWindow(config.settings, path.join(__dirname, '..', 'build', 'icon.png'));
  const controller = new PanelController(win);
  panel = controller;
  controller.onMoved((p) => {
    config = { ...config, settings: { ...config.settings, windowPosition: p } };
    store.save(config);
  });
  /**
   * 貼り付けるアプリが入るまでグリッドを広げる。広げたら画面に送る（保存は呼び出し側）。
   * パネルの大きさが変わったとき・画面から保存したとき・最小の大きさを測ったときに呼ぶ
   */
  const fitDock = (): boolean => {
    const r = fitDockTiles(config, { width: config.settings.panelSize, height: config.settings.panelHeight }, win.webContents.getZoomFactor());
    if (!r.changed) return false;
    config = r.config;
    controller.send({ type: 'tiles', tiles: config.tiles });
    return true;
  };
  let syncLater: () => void = () => {};
  controller.onResized(({ panelSize, panelHeight, position }) => {
    config = { ...config, settings: { ...config.settings, panelSize, panelHeight, windowPosition: position } };
    const grown = fitDock();
    store.save(config);
    controller.send({ type: 'panel-size', panelSize, panelHeight });
    controller.send({ type: 'zoom', zoom: win.webContents.getZoomFactor() });
    if (grown) syncLater();
  });

  // パネル上に表示するグリッド（Windows のみ）。ほかの OS ではクリックで起動と同じに動く
  const winApi = loadWinApi();
  const dock = winApi
    ? new DockManager({
        win: winApi,
        // 新しい窓を開いてほしいので、起動済みの窓を手前に出す代わりにはしない
        launch: (target) => launch(target, { ...launchDeps, focusExisting: () => false }),
        now: () => Date.now(),
        toScreen: (r) => screen.dipToScreenRect(win, r),
        setClosed: (tileId, closed) => {
          config = {
            ...config,
            tiles: config.tiles.map((t) => {
              if (t.id !== tileId || displayOf(t) !== 'dock') return t;
              const { closed: _old, ...rest } = t.dock ?? {};
              return { ...t, dock: closed ? { ...rest, closed: true } : rest };
            }),
          };
          store.save(config);
        },
        setMin: (tileId, min) => {
          config = {
            ...config,
            tiles: config.tiles.map((t) => (t.id === tileId && displayOf(t) === 'dock' ? { ...t, dock: { ...t.dock, min } } : t)),
          };
          const grown = fitDock();
          store.save(config);
          // 広げたグリッドを返し、貼り付けの途中のままそこに置いてもらう
          return grown ? (config.tiles.find((t) => t.id === tileId) ?? null) : null;
        },
        records: dockRecordFile(app.getPath('userData')),
        emit: (states, notice) => controller.send({ type: 'dock-state', states, notice }),
      })
    : null;
  const geom = (): PanelGeom => ({
    bounds: win.getBounds(),
    zoom: win.webContents.getZoomFactor(),
    minimized: win.isMinimized() || !win.isVisible(),
    alwaysOnTop: config.settings.alwaysOnTop,
  });
  let poll: ReturnType<typeof setInterval> | null = null;
  const syncDock = () => {
    if (!dock || win.isDestroyed()) return;
    dock.update(config.tiles, geom());
    // 貼り付けるグリッドがないときは確認を止める
    const any = config.tiles.some((t) => displayOf(t) === 'dock');
    if (any && !poll) poll = setInterval(() => dock.tick(), DOCK_POLL_MS);
    if (!any && poll) {
      clearInterval(poll);
      poll = null;
    }
  };
  syncLater = syncDock;
  if (dock) {
    win.on('move', syncDock);
    win.on('resize', syncDock);
    win.on('show', syncDock);
    win.on('focus', () => dock.onPanelFocus());
    win.on('minimize', () => dock.onMinimize());
    win.on('restore', () => {
      dock.onRestore();
      syncDock();
    });
    // Windows のサインアウト・シャットダウンでも窓を元に戻す
    win.on('session-end', () => dock.releaseAll());
    releaseDocked = () => dock.releaseAll();
  }

  const launchTile = async (id: string) => {
    const tile = config.tiles.find((t) => t.id === id);
    if (!tile?.target) return { ok: false as const, error: 'グリッドに何も登録されていません' };
    if (dock && displayOf(tile) === 'dock') {
      controller.restore();
      return dock.focusTile(id);
    }
    return launch(tile.target, launchDeps);
  };

  const registerHotkeys = () =>
    applyHotkeys(registrar, config, {
      togglePanel: () => controller.toggle(() => dock?.ownsForeground() ?? false),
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
        args: [STARTUP_ARG],
      });
    }
  };

  let appsPromise: ReturnType<typeof listInstalledApps> | null = null;

  registerIpc({
    win,
    panel: controller,
    getState: (): AppState => ({
      config,
      notice: loaded.notice,
      hotkeyStatus,
      visible: win.isVisible() && !win.isMinimized(),
      dockStates: dock?.states() ?? {},
      zoom: win.webContents.getZoomFactor(),
    }),
    getConfig: () => config,
    applyConfig: (next) => {
      // ウィンドウ位置と、貼り付けた窓を閉じた印は本体が記録したものが正しい。画面側の値は古いことがある
      config = keepMainOwned(next, config);
      // 大きさ・縮小率を先に反映してから、貼り付けるアプリが入るまで広げ直す（画面の配置が古くて小さくても）
      controller.apply(config.settings);
      controller.send({ type: 'zoom', zoom: win.webContents.getZoomFactor() });
      fitDock();
      store.save(config);
      syncDock();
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
    getStats: createStatsSampler(),
    prepareImport: (file) => store.prepareImport(file),
    setDockBlocked: (blocked) => dock?.setBlocked(blocked),
    dockWindows: (target) => dock?.choices(target) ?? [],
    suspendHotkeys: (suspend) => {
      if (suspend) globalShortcut.unregisterAll();
      else hotkeyStatus = registerHotkeys();
    },
  });

  hotkeyStatus = registerHotkeys();

  void win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // サインイン時の自動起動（以前の版の --hidden も同じ扱い）では、フォーカスを奪わずに表示する
  const atLogin = process.argv.includes(STARTUP_ARG) || process.argv.includes('--hidden');
  win.once('ready-to-show', () => controller.showAtStartup(!atLogin));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => panel?.restore());
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('before-quit', () => releaseDocked());
  void app
    .whenReady()
    .then(start)
    .catch((e: unknown) => {
      // 窓がないまま残り、二重起動の防止で再起動もできなくなるのを避ける
      dialog.showErrorBox('マイパネルを起動できませんでした', e instanceof Error ? e.message : String(e));
      app.exit(1);
    });
}
