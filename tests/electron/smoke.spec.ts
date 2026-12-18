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

test('starts with sample tiles in a square window and writes config', async () => {
  const app = await launchApp();
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  const b = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
  expect(b.width).toBe(600);
  expect(b.height).toBe(600);
  expect(fs.existsSync(path.join(dir, 'config.json'))).toBe(true);
  await app.close();
});

test('--hidden starts without showing the panel', async () => {
  const app = await launchApp(['--hidden']);
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(false);
  await app.close();
});

test('saving a new panel size resizes the window and persists', async () => {
  const app = await launchApp();
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  await win.evaluate(async () => {
    const s = await window.panelApi.getState();
    s.config.settings.panelSize = 400;
    await window.panelApi.saveConfig(s.config);
  });
  const b = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
  expect([b.width, b.height]).toEqual([400, 400]);
  expect(JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')).settings.panelSize).toBe(400);
  await app.close();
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

test('a startup notice from a --hidden start waits until the panel is first shown', async () => {
  fs.writeFileSync(path.join(dir, 'config.json'), '{ broken');
  const app = await launchApp(['--hidden']);
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  await win.waitForTimeout(4500);
  // 2 つ目の起動（スタートメニューから再度開く）と同じ経路でパネルを出す
  await app.evaluate(({ app }) => {
    app.emit('second-instance', {}, [], '');
  });
  await expect(win.getByTestId('toast')).toContainText('設定ファイルを読み込めなかったため');
  await app.close();
});
