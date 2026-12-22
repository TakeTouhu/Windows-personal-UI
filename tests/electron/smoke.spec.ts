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
    return { visible: w.isVisible(), minimized: w.isMinimized(), minimizable: w.isMinimizable(), onTop: w.isAlwaysOnTop(), zoom: w.webContents.getZoomFactor() };
  });
const savedConfig = () => JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));

test('起動するとパネルが横長のウィンドウで見え、設定ファイルができる', async () => {
  const app = await launchApp();
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  const st = await winState(app);
  expect(st).toMatchObject({ visible: true, minimized: false, minimizable: true, onTop: false });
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

test('横幅と「常に手前」を保存すると、ウィンドウに反映される', async () => {
  const app = await launchApp();
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  const before = await bounds(app);
  await win.evaluate(async () => {
    const s = await window.panelApi.getState();
    s.config.settings.panelSize = 720;
    s.config.settings.alwaysOnTop = true;
    await window.panelApi.saveConfig(s.config);
  });
  const b = await bounds(app);
  expect(b.width).toBeLessThan(before.width);
  expect(b.width / b.height).toBeCloseTo(720 / 758, 2);
  expect((await winState(app)).onTop).toBe(true);
  expect(savedConfig().settings).toMatchObject({ panelSize: 720, alwaysOnTop: true });
  await app.close();
});

test('閉じるボタンの操作でアプリが終了する', async () => {
  const app = await launchApp();
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  const exited = new Promise((r) => app.process().once('exit', r));
  await win.evaluate(() => window.panelApi.close());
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
  expect((await winState(app)).visible).toBe(true);
  await expect(win.getByTestId('toast')).toContainText('設定ファイルを読み込めなかったため');
  await app.close();
});
