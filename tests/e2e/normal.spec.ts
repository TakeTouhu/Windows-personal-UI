import { expect, test } from '@playwright/test';
import { calls, configWith, emit, openPanel } from './fixtures';

test('tiles are placed proportionally at 600px and 360px', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 6, y: 12, w: 18, h: 9, label: '設定' }]) });
  await expect(page.getByTestId('tile')).toHaveCount(1);
  expect(await page.getByTestId('tile').boundingBox()).toEqual({ x: 60, y: 120, width: 180, height: 90 });
  await page.setViewportSize({ width: 360, height: 360 });
  expect(await page.getByTestId('tile').boundingBox()).toEqual({ x: 36, y: 72, width: 108, height: 54 });
});

test('double trigger: single click does nothing, double click launches and hides', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', trigger: 'double' }]) });
  await page.getByTestId('tile').click();
  expect(await calls(page, 'launch')).toEqual([]);
  await page.getByTestId('tile').dblclick();
  await expect.poll(() => calls(page, 'launch')).toEqual([['a']]);
  await expect.poll(() => calls(page, 'hidePanel')).toHaveLength(1);
});

test('single trigger launches on click; hideAfterLaunch=false keeps panel', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', trigger: 'single' }], { hideAfterLaunch: false }) });
  await page.getByTestId('tile').click();
  await expect.poll(() => calls(page, 'launch')).toEqual([['a']]);
  expect(await calls(page, 'hidePanel')).toEqual([]);
});

test('launch failure shows a toast and keeps the panel', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a' }]), launchResult: { ok: false, error: 'ENOENT' } });
  await page.getByTestId('tile').dblclick();
  await expect(page.getByTestId('toast')).toHaveText('起動できませんでした: ENOENT');
  expect(await calls(page, 'hidePanel')).toEqual([]);
});

test('unassigned tile does not launch', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', target: null }]) });
  await page.getByTestId('tile').dblclick();
  expect(await calls(page, 'launch')).toEqual([]);
});

test('Esc hides the panel', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await expect(page.getByTestId('panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(() => calls(page, 'hidePanel')).toHaveLength(1);
});

test('startup notice and failed hotkeys are shown', async ({ page }) => {
  await openPanel(page, {
    config: configWith([{ id: 'a', hotkey: 'Control+Alt+K' }]),
    notice: 'お知らせ',
    hotkeyStatus: { panel: false, failedTileIds: ['a'] },
  });
  await expect(page.getByTestId('toast')).toContainText('お知らせ');
  await expect(page.getByTestId('toast')).toContainText('ホットキー「Ctrl + Alt + Space」を登録できませんでした（他のアプリが使用中の可能性があります）');
  await expect(page.getByTestId('toast')).toContainText('ホットキー「Ctrl + Alt + K」を登録できませんでした（他のアプリが使用中の可能性があります）');
});

test('edit toggle and tray event enter edit mode', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await page.getByTestId('edit-toggle').click();
  await expect(page.getByTestId('toolbar')).toBeVisible();
  await expect.poll(() => calls(page, 'setEditing')).toEqual([[true]]);
  await page.getByTestId('toolbar-done').click();
  await expect(page.getByTestId('toolbar')).toBeHidden();
  await emit(page, { type: 'enter-edit' });
  await expect(page.getByTestId('toolbar')).toBeVisible();
});

test('grid tiles have almost square corners and thin gaps', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a' }]) });
  const body = page.locator('[data-tile-id="a"] .tile-body');
  const style = await body.evaluate((el) => {
    const cs = getComputedStyle(el);
    const tile = getComputedStyle(el.parentElement!);
    return { radius: parseFloat(cs.borderTopLeftRadius), inset: parseFloat(tile.paddingLeft) };
  });
  expect(style.radius).toBeLessThanOrEqual(3);
  expect(style.inset).toBeLessThanOrEqual(2);
});

test('messages wait while the panel is hidden and count down once it is shown', async ({ page }) => {
  await page.clock.install();
  await openPanel(page, { config: configWith([]), notice: '起動時のお知らせ', visible: false });
  await page.clock.runFor(10_000);
  await expect(page.getByTestId('toast')).toHaveText('起動時のお知らせ');
  await emit(page, { type: 'shown' });
  await page.clock.runFor(3_000);
  await expect(page.getByTestId('toast')).toHaveText('起動時のお知らせ');
  await emit(page, { type: 'hidden' });
  await page.clock.runFor(10_000);
  await expect(page.getByTestId('toast')).toHaveText('起動時のお知らせ');
  await emit(page, { type: 'shown' });
  await page.clock.runFor(4_500);
  await expect(page.getByTestId('toast')).toHaveCount(0);
});
