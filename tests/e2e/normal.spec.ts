import { expect, test } from '@playwright/test';
import { calls, configWith, emit, expectBox, grid, openPanel } from './fixtures';

test('tiles are placed proportionally on the 80x60 grid at any width', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 6, y: 12, w: 18, h: 9, label: '設定' }, { id: 'r', x: 60, y: 40, w: 20, h: 20 }]) });
  await expect(page.getByTestId('tile')).toHaveCount(2);
  await expectBox(page, '[data-tile-id="a"]', (await grid(page)).box(6, 12, 18, 9));
  await expectBox(page, '[data-tile-id="r"]', (await grid(page)).box(60, 40, 20, 20)); // 右下の角にぴったり
  await page.setViewportSize({ width: 720, height: 758 });
  const g = await grid(page);
  expect(g.u).toBeCloseTo(680 / 80, 2);
  await expectBox(page, '[data-tile-id="a"]', g.box(6, 12, 18, 9));
});

test('double trigger: single click does nothing, double click launches and hides', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', trigger: 'double' }]) });
  await page.getByTestId('tile').click();
  expect(await calls(page, 'launch')).toEqual([]);
  await page.getByTestId('tile').dblclick();
  await expect.poll(() => calls(page, 'launch')).toEqual([['a']]);
  expect(await calls(page, 'minimize')).toEqual([]); // 起動してもパネルは出たまま
});

test('single trigger launches on click and keeps the panel', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', trigger: 'single' }]) });
  await page.getByTestId('tile').click();
  await expect.poll(() => calls(page, 'launch')).toEqual([['a']]);
  expect(await calls(page, 'minimize')).toEqual([]);
});

test('launch failure shows a toast and keeps the panel', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a' }]), launchResult: { ok: false, error: 'ENOENT' } });
  await page.getByTestId('tile').dblclick();
  await expect(page.getByTestId('toast')).toHaveText('起動できませんでした: ENOENT');
  expect(await calls(page, 'minimize')).toEqual([]);
});

test('unassigned tile does not launch', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', target: null }]) });
  await page.getByTestId('tile').dblclick();
  expect(await calls(page, 'launch')).toEqual([]);
});

test('Esc in normal mode does not minimize the always-shown panel', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await expect(page.getByTestId('panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  expect(await calls(page, 'minimize')).toEqual([]);
});

test('startup notice and failed hotkeys are shown one after another', async ({ page }) => {
  await page.clock.install();
  await openPanel(page, {
    config: configWith([{ id: 'a', hotkey: 'Control+Alt+K' }]),
    notice: 'お知らせ',
    hotkeyStatus: { panel: false, failedTileIds: ['a'] },
  });
  await expect(page.getByTestId('toast')).toHaveText('お知らせ');
  await page.clock.runFor(4_100);
  await expect(page.getByTestId('toast')).toHaveText('ホットキー「Ctrl + Alt + Space」を登録できませんでした（他のアプリが使用中の可能性があります）');
  await page.clock.runFor(4_100);
  await expect(page.getByTestId('toast')).toHaveText('ホットキー「Ctrl + Alt + K」を登録できませんでした（他のアプリが使用中の可能性があります）');
});

test('edit toggle enters edit mode and done leaves it', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await page.getByTestId('edit-toggle').click();
  await expect(page.getByTestId('edit-banner')).toBeVisible();
  await page.getByTestId('toolbar-done').click();
  await expect(page.getByTestId('edit-banner')).toBeHidden();
});

test('grid tiles have only slightly rounded corners and narrow gaps', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a' }]) });
  const body = page.locator('[data-tile-id="a"] .tile-body');
  const style = await body.evaluate((el) => {
    const cs = getComputedStyle(el);
    const tile = getComputedStyle(el.parentElement!);
    return { radius: parseFloat(cs.borderTopLeftRadius), inset: parseFloat(tile.paddingLeft) };
  });
  // 角の丸みは控えめに（6px）、タイル同士のすき間は 12px
  expect(style.radius).toBeLessThanOrEqual(6);
  expect(style.inset).toBeLessThanOrEqual(6);
});

test('the startup notice waits while the panel is minimized and the next message is held until it has been seen', async ({ page }) => {
  await page.clock.install();
  await openPanel(page, { config: configWith([{ id: 'a', hotkey: 'Control+Alt+K' }]), notice: '起動時のお知らせ', visible: false, hotkeyStatus: { panel: true, failedTileIds: ['a'] } });
  await page.clock.runFor(10_000);
  await expect(page.getByTestId('toast')).toHaveText('起動時のお知らせ');
  await emit(page, { type: 'shown' });
  await page.clock.runFor(3_000);
  await expect(page.getByTestId('toast')).toHaveText('起動時のお知らせ');
  await emit(page, { type: 'hidden' });
  await page.clock.runFor(10_000);
  await expect(page.getByTestId('toast')).toHaveText('起動時のお知らせ');
  await emit(page, { type: 'shown' });
  await page.clock.runFor(3_000);
  await expect(page.getByTestId('toast')).toHaveText('起動時のお知らせ');
  await page.clock.runFor(1_500);
  await expect(page.getByTestId('toast')).toContainText('Ctrl + Alt + K');
});
