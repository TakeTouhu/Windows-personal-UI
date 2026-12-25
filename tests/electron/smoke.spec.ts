import { _electron as electron, expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dir: string;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mypanel-'));
});

function launchApp(extraArgs: string[] = []) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
  env.LAUNCHER_USER_DATA = dir;
  return electron.launch({ args: ['dist/main.js', '--no-sandbox', ...extraArgs], env });
}

const bounds = (app: Awaited<ReturnType<typeof launchApp>>) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
const winState = (app: Awaited<ReturnType<typeof launchApp>>) =>
  app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    return { visible: w.isVisible(), minimized: w.isMinimized(), minimizable: w.isMinimizable(), resizable: w.isResizable(), onTop: w.isAlwaysOnTop(), zoom: w.webContents.getZoomFactor() };
  });
const savedConfig = () => JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));

test('起動するとパネルが横長のウィンドウで見え、設定ファイルができる', async () => {
  const app = await launchApp();
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  const st = await winState(app);
  expect(st).toMatchObject({ visible: true, minimized: false, minimizable: true, resizable: true, onTop: false });
  const b = await bounds(app);
  // 960×938 が作業領域に入らなければ同じ比率で縮む
  expect(b.width / b.height).toBeCloseTo(960 / 938, 2);
  expect(b.width).toBeCloseTo(960 * st.zoom, -1);
  expect(fs.existsSync(path.join(dir, 'config.json'))).toBe(true);
  await app.close();
});

test('最小化して、2 回目の起動で元に戻る', async () => {
  const app = await launchApp();
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  await win.evaluate(() => window.panelApi.minimize());
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(true);
  await app.evaluate(({ app }) => {
    app.emit('second-instance', {}, [], '');
  });
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(false);
  await app.close();
});

test('ウィンドウを動かすと位置が保存され、画面側の古い位置では上書きされない', async () => {
  const app = await launchApp();
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  const stale = await win.evaluate(() => window.panelApi.getState().then((s) => s.config));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setPosition(30, 20));
  await expect.poll(() => savedConfig().settings.windowPosition, { timeout: 5000 }).toEqual({ x: 30, y: 20 });
  await win.evaluate((c) => window.panelApi.saveConfig(c), stale);
  expect(savedConfig().settings.windowPosition).toEqual({ x: 30, y: 20 });
  await app.close();
});

test('幅・高さと「常に手前」を保存すると、ウィンドウに反映される', async () => {
  const app = await launchApp();
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  const before = await bounds(app);
  await win.evaluate(async () => {
    const s = await window.panelApi.getState();
    s.config.settings.panelSize = 720;
    s.config.settings.panelHeight = 600;
    s.config.settings.alwaysOnTop = true;
    await window.panelApi.saveConfig(s.config);
  });
  const b = await bounds(app);
  expect(b.width).toBeLessThan(before.width);
  expect(b.width / b.height).toBeCloseTo(720 / 600, 2);
  expect((await winState(app)).onTop).toBe(true);
  expect(savedConfig().settings).toMatchObject({ panelSize: 720, panelHeight: 600, alwaysOnTop: true });
  await app.close();
});

test('閉じるボタンの操作でアプリが終了する', async () => {
  const app = await launchApp();
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  const exited = new Promise((r) => app.process().once('exit', r));
  // 上の帯の「×」。押した直後にウィンドウが閉じるので、クリックの完了は待たない
  await win.getByTestId('window-close').click({ noWaitAfter: true }).catch(() => undefined);
  await exited;
});

test('the panel window never navigates away (e.g. a dropped file)', async () => {
  const app = await launchApp();
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  await win.evaluate(() => {
    location.href = 'file:///etc/hostname';
  });
  await win.waitForTimeout(800);
  const url = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getURL());
  expect(url).toMatch(/renderer\/index\.html$/);
  expect(await win.evaluate(() => document.querySelectorAll('[data-testid=tile]').length)).toBe(5);
  await app.close();
});

test('サインイン時の起動（--startup）でもパネルは見え、設定ファイルのお知らせが出る', async () => {
  fs.writeFileSync(path.join(dir, 'config.json'), '{ broken');
  const app = await launchApp(['--startup']);
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  // 表示は最初の描画のあと（ready-to-show）なので、少し待つ
  await expect.poll(async () => (await winState(app)).visible).toBe(true);
  await expect(win.getByTestId('toast')).toContainText('設定ファイルを読み込めなかったため');
  await app.close();
});

test('新しい画面が実際のアプリで動く: 上の帯・下の帯・CPU・種類ラベル・同梱フォント・最小化ボタン', async () => {
  // 起動直後の「見えているか」の問い合わせが表示より先でも、表示されたことが画面に伝わり、CPU などの更新が始まる
  const app = await launchApp();
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  await expect(win.getByTestId('brand')).toContainText('MY PANEL');
  await expect(win.getByTestId('search-input')).toBeVisible();
  await expect(win.getByTestId('panel-hotkey')).toHaveText('Ctrl + Alt + Space');
  // 本体が計算した CPU とメモリ（最初は CPU が -- のこともある）
  await expect(win.getByTestId('stats')).toContainText(/CPU (\d+|--)% · RAM \d+\.\d \/ \d+ GB/, { timeout: 3000 });
  await expect(win.locator('[data-tile-id] [data-testid=tile-kind]').first()).toBeVisible();
  expect(await win.locator('[data-testid=tile-kind]').allTextContents()).toEqual(['SYS', 'DIR', 'DIR', 'APP', 'SYS']);
  // 同梱フォントが CSP の下で読み込めている
  const fonts = await win.evaluate(() =>
    Promise.all(['12px "Instrument Sans"', '20px "Material Symbols Outlined"'].map((f) => document.fonts.load(f).then((x) => x.length))),
  );
  expect(fonts).toEqual([1, 1]);
  // 上の帯の「—」で最小化し、2 回目の起動で戻る
  await win.getByTestId('window-minimize').click();
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(true);
  await app.evaluate(({ app }) => {
    app.emit('second-instance', {}, [], '');
  });
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(false);
  await app.close();
});

test('パネル上に表示の API がある。Windows 以外では使う窓の一覧は空で、状態もない', async () => {
  const app = await launchApp();
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  const r = await win.evaluate(async () => {
    const api = (window as unknown as { panelApi: { setDockBlocked(b: boolean): void; listDockWindows(t: unknown): Promise<unknown>; getState(): Promise<{ dockStates: unknown }> } }).panelApi;
    api.setDockBlocked(true);
    api.setDockBlocked(false);
    return { windows: await api.listDockWindows({ kind: 'system', presetId: 'calc' }), states: (await api.getState()).dockStates };
  });
  expect(r).toEqual({ windows: [], states: {} });
  await app.close();
});
