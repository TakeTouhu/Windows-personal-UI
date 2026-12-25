import { expect, test } from '@playwright/test';
import { calls, configWith, enterEdit, lastSaved, lastSavedOrNull, openPanel } from './fixtures';

test('opens from the header settings button in either mode; changes save immediately', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await enterEdit(page);
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  await expect(page.getByTestId('settings-hide-on-blur')).toHaveCount(0);
  await expect(page.getByTestId('settings-hide-after-launch')).toHaveCount(0);
  await page.getByTestId('settings-login').check();
  await page.getByTestId('settings-size').fill('1000');
  await expect(page.getByTestId('settings-size-value')).toHaveText('1000px');
  expect((await lastSaved(page)).settings).toMatchObject({ launchAtLogin: true, panelSize: 1000 });
  await page.getByTestId('settings-close').click();
  await expect(page.getByTestId('settings-dialog')).toBeHidden();
  await page.getByTestId('toolbar-done').click();
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
});

test('size slider moves in 20px steps between the limits', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await page.getByTestId('open-settings').click();
  const size = page.getByTestId('settings-size');
  await expect(size).toHaveAttribute('min', '720');
  await expect(size).toHaveAttribute('max', '2560');
  await expect(size).toHaveAttribute('step', '20');
  await expect(page.getByTestId('settings-size-value')).toHaveText('960px');
});

test('Esc closes the settings dialog', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-close').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('settings-dialog')).toBeHidden();
  expect(await calls(page, 'minimize')).toEqual([]);
});

test('panel hotkey must not clash with a tile hotkey', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', hotkey: 'Control+Alt+A' }]) });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-hotkey').focus();
  await page.keyboard.press('Control+Alt+A');
  await expect(page.getByTestId('hotkey-error')).toHaveText('ほかで使用中のホットキーです');
  expect((await lastSavedOrNull(page))?.settings.panelHotkey ?? 'Control+Alt+Space').toBe('Control+Alt+Space');
});

test('a new panel hotkey is saved; a failed registration is reported', async ({ page }) => {
  await openPanel(page, { config: configWith([]), saveStatus: { panel: false, failedTileIds: [] } });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-hotkey').focus();
  await page.keyboard.press('Control+Alt+P');
  await expect(page.getByTestId('settings-hotkey')).toHaveValue('Ctrl + Alt + P');
  expect((await lastSaved(page)).settings.panelHotkey).toBe('Control+Alt+P');
  await expect(page.getByTestId('toast')).toHaveText('ホットキー「Ctrl + Alt + P」を登録できませんでした（他のアプリが使用中の可能性があります）');
});

test('the panel hotkey cannot be cleared', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('hotkey-clear')).toHaveCount(0);
  await page.getByTestId('settings-hotkey').focus();
  await page.keyboard.press('Backspace');
  await expect(page.getByTestId('settings-hotkey')).toHaveValue('Ctrl + Alt + Space');
  expect(await calls(page, 'saveConfig')).toEqual([]);
});

test('import replaces the layout and reports dropped tiles', async ({ page }) => {
  const imported = configWith([{ id: 'z', x: 40, y: 40, w: 10, h: 10, label: 'インポート' }]);
  await openPanel(page, { config: configWith([{ id: 'a' }]), importResult: { ok: true, config: imported, dropped: 2 } });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-import').click();
  await expect(page.getByTestId('toast')).toHaveText('読み込みました（2件の不正なグリッドを除外）');
  await expect(page.locator('[data-tile-id="z"]')).toBeVisible();
  await expect(page.locator('[data-tile-id="a"]')).toHaveCount(0);
  expect((await lastSaved(page)).tiles.map((t) => t.id)).toEqual(['z']);
});

test('a clean import says so', async ({ page }) => {
  const imported = configWith([{ id: 'z' }], { panelSize: 480 });
  await openPanel(page, { config: configWith([{ id: 'a' }]), importResult: { ok: true, config: imported, dropped: 0 } });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-import').click();
  await expect(page.getByTestId('toast')).toHaveText('読み込みました');
  await expect(page.getByTestId('settings-size-value')).toHaveText('480px');
});

test('failed import keeps the current layout', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a' }]), importResult: { ok: false, error: 'JSONとして読み込めません' } });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-import').click();
  await expect(page.getByTestId('toast')).toHaveText('読み込めませんでした: JSONとして読み込めません');
  await expect(page.locator('[data-tile-id="a"]')).toBeVisible();
  expect(await calls(page, 'saveConfig')).toEqual([]);
});

test('cancelled import does nothing; export calls the API and confirms', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a' }]), importResult: null });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-import').click();
  await expect.poll(() => calls(page, 'importConfig')).toHaveLength(1);
  await expect(page.getByTestId('toast')).toHaveCount(0);
  expect(await calls(page, 'saveConfig')).toEqual([]);
  await page.getByTestId('settings-export').click();
  await expect.poll(() => calls(page, 'exportConfig')).toHaveLength(1);
  await expect(page.getByTestId('toast')).toHaveText('書き出しました');
});

test('cancelled export says nothing; a failed export is reported', async ({ page }) => {
  await openPanel(page, { config: configWith([]), exportResult: false });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-export').click();
  await expect.poll(() => calls(page, 'exportConfig')).toHaveLength(1);
  await expect(page.getByTestId('toast')).toHaveCount(0);

  await openPanel(page, { config: configWith([]), exportResult: 'error' });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-export').click();
  await expect(page.getByTestId('toast')).toHaveText('書き出せませんでした');
});

test('設定: 見出しと × があり、大きさは幅 720〜2560・高さ 480〜1600、隠す設定はない', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await page.getByTestId('open-settings').click();
  const dlg = page.getByTestId('settings-dialog');
  await expect(dlg.getByTestId('dialog-title')).toHaveText('設定');
  await expect(dlg).toContainText('パネルの大きさ');
  await expect(page.getByTestId('settings-size')).toHaveAttribute('min', '720');
  await expect(page.getByTestId('settings-size')).toHaveAttribute('max', '2560');
  await expect(page.getByTestId('settings-height')).toHaveAttribute('min', '480');
  await expect(page.getByTestId('settings-height')).toHaveAttribute('max', '1600');
  await expect(page.getByTestId('settings-hide-on-blur')).toHaveCount(0);
  await expect(page.getByTestId('settings-hide-after-launch')).toHaveCount(0);
  await expect(dlg).toHaveCSS('border-top-left-radius', '12px');
  await dlg.getByTestId('dialog-close').click();
  await expect(dlg).toHaveCount(0);
});

test('ドラッグで変えた横幅が設定に出て、別の変更を保存しても戻らない', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await page.evaluate(() => (window as unknown as { __emit(e: unknown): void }).__emit({ type: 'panel-size', panelSize: 1200, panelHeight: 640 }));
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('settings-size-value')).toHaveText('1200px');
  await expect(page.getByTestId('settings-height-value')).toHaveText('640px');
  await page.getByTestId('settings-login').check();
  expect((await lastSaved(page)).settings).toMatchObject({ launchAtLogin: true, panelSize: 1200, panelHeight: 640 });
});

test('パネルの高さのスライダーで高さを変えられる', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-height').fill('700');
  await expect(page.getByTestId('settings-height-value')).toHaveText('700px');
  expect((await lastSaved(page)).settings).toMatchObject({ panelHeight: 700 });
});
