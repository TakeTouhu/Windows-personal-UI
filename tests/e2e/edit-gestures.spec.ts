import { expect, test } from '@playwright/test';
import type { Config } from '../../src/shared/types';
import { calls, configWith, drag, enterEdit, openPanel } from './fixtures';

test('drag on empty space creates a tile and opens the dialog', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await enterEdit(page);
  await drag(page, [100, 100], [220, 200]);
  await expect(page.getByTestId('tile')).toHaveCount(1);
  expect(await page.getByTestId('tile').boundingBox()).toEqual({ x: 100, y: 100, width: 120, height: 100 });
  await expect(page.getByTestId('tile-dialog')).toBeVisible();
  const saved = (await calls(page, 'saveConfig')).at(-1)![0] as Config;
  expect(saved.tiles[0]).toMatchObject({ x: 10, y: 10, w: 12, h: 10, label: '新しいグリッド', color: 'slate', trigger: 'double', hotkey: null, target: null });
});

test('click or tiny drag on empty space creates nothing', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await enterEdit(page);
  await page.mouse.click(300, 300);
  await drag(page, [300, 300], [315, 315]);
  await expect(page.getByTestId('tile')).toHaveCount(0);
  expect(await calls(page, 'saveConfig')).toEqual([]);
});

test('creating over an existing tile is refused', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 10, y: 10, w: 10, h: 10 }]) });
  await enterEdit(page);
  await drag(page, [50, 50], [150, 150]);
  await expect(page.getByTestId('tile')).toHaveCount(1);
  expect(await calls(page, 'saveConfig')).toEqual([]);
});

test('move snaps to the neighbour edge with a guide', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 0, y: 0, w: 10, h: 10 }, { id: 'b', x: 30, y: 0, w: 10, h: 10 }]) });
  await enterEdit(page);
  await page.mouse.move(350, 50);
  await page.mouse.down();
  await page.mouse.move(160, 50, { steps: 5 });
  await expect(page.getByTestId('guide')).toHaveCount(1);
  await page.mouse.up();
  expect((await page.locator('[data-tile-id="b"]').boundingBox())!.x).toBe(100);
  await expect(page.getByTestId('guide')).toHaveCount(0);
});

test('drop on another tile reverts', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 0, y: 0, w: 10, h: 10 }, { id: 'b', x: 30, y: 0, w: 10, h: 10 }]) });
  await enterEdit(page);
  await page.mouse.move(350, 50);
  await page.mouse.down();
  await page.mouse.move(60, 50, { steps: 5 });
  await expect(page.getByTestId('ghost')).toHaveAttribute('data-invalid', 'true');
  await page.mouse.up();
  expect((await page.locator('[data-tile-id="b"]').boundingBox())!.x).toBe(300);
});

test('releasing outside the window ends the gesture', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'b', x: 30, y: 0, w: 10, h: 10 }]) });
  await enterEdit(page);
  await page.mouse.move(350, 50);
  await page.mouse.down();
  await page.mouse.move(700, 50, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId('ghost')).toHaveCount(0);
  const box = (await page.locator('[data-tile-id="b"]').boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(600);
});

test('resize with the east handle', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 0, y: 0, w: 10, h: 10 }]) });
  await enterEdit(page);
  await page.locator('[data-tile-id="a"]').click();
  const h = (await page.getByTestId('handle-e').boundingBox())!;
  await drag(page, [h.x + h.width / 2, h.y + h.height / 2], [h.x + h.width / 2 + 50, h.y + h.height / 2]);
  expect((await page.locator('[data-tile-id="a"]').boundingBox())!.width).toBe(150);
});

test('double click in edit mode opens the dialog and does not launch', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a' }]) });
  await enterEdit(page);
  await page.locator('[data-tile-id="a"]').dblclick();
  await expect(page.getByTestId('tile-dialog')).toBeVisible();
  expect(await calls(page, 'launch')).toEqual([]);
});
