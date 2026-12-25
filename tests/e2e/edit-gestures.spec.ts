import { expect, test } from '@playwright/test';
import type { Config } from '../../src/shared/types';
import { calls, configWith, drag, enterEdit, expectBox, grid, openPanel } from './fixtures';

test('drag on empty space creates a tile and opens the dialog', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await enterEdit(page);
  const g = await grid(page);
  await drag(page, g.pt(10, 10), g.pt(22, 20));
  await expect(page.getByTestId('tile')).toHaveCount(1);
  await expectBox(page, '[data-testid=tile]', g.box(10, 10, 12, 10));
  await expect(page.getByTestId('tile-dialog')).toBeVisible();
  const saved = (await calls(page, 'saveConfig')).at(-1)![0] as Config;
  expect(saved.tiles[0]).toMatchObject({ x: 10, y: 10, w: 12, h: 10, label: '新しいグリッド', trigger: 'double', hotkey: null, target: null });
});

test('click or tiny drag on empty space creates nothing', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await enterEdit(page);
  const g = await grid(page);
  const [x, y] = g.pt(30, 30);
  await page.mouse.click(x, y);
  await drag(page, [x, y], [x + 15, y + 15]);
  await expect(page.getByTestId('tile')).toHaveCount(0);
  expect(await calls(page, 'saveConfig')).toEqual([]);
});

test('creating over an existing tile is refused', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 10, y: 10, w: 10, h: 10 }]) });
  await enterEdit(page);
  const g = await grid(page);
  await drag(page, g.pt(5, 5), g.pt(15, 15));
  await expect(page.getByTestId('tile')).toHaveCount(1);
  expect(await calls(page, 'saveConfig')).toEqual([]);
});

test('move snaps to the neighbour edge with a guide', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 0, y: 0, w: 10, h: 10 }, { id: 'b', x: 30, y: 0, w: 10, h: 10 }]) });
  await enterEdit(page);
  const g = await grid(page);
  await page.mouse.move(...g.pt(35, 5));
  await page.mouse.down();
  await page.mouse.move(...g.pt(16, 5), { steps: 5 });
  await expect(page.getByTestId('guide')).toHaveCount(1);
  await page.mouse.up();
  await expectBox(page, '[data-tile-id="b"]', g.box(10, 0, 10, 10));
  await expect(page.getByTestId('guide')).toHaveCount(0);
});

test('drop on another tile reverts', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 0, y: 0, w: 10, h: 10 }, { id: 'b', x: 30, y: 0, w: 10, h: 10 }]) });
  await enterEdit(page);
  const g = await grid(page);
  await page.mouse.move(...g.pt(35, 5));
  await page.mouse.down();
  await page.mouse.move(...g.pt(6, 5), { steps: 5 });
  await expect(page.getByTestId('ghost')).toHaveAttribute('data-invalid', 'true');
  await page.mouse.up();
  await expectBox(page, '[data-tile-id="b"]', g.box(30, 0, 10, 10));
});

test('releasing outside the window ends the gesture', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'b', x: 30, y: 0, w: 10, h: 10 }]) });
  await enterEdit(page);
  const g = await grid(page);
  await page.mouse.move(...g.pt(35, 5));
  await page.mouse.down();
  await page.mouse.move(1200, g.pt(35, 5)[1], { steps: 5 }); // ウィンドウの外（右）で離す
  await page.mouse.up();
  await expect(page.getByTestId('ghost')).toHaveCount(0);
  const box = (await page.locator('[data-tile-id="b"]').boundingBox())!;
  const right = g.box(0, 0, 80, 60);
  expect(box.x + box.width).toBeLessThanOrEqual(right.x + right.width + 0.5);
});

test('resize with the east handle', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 0, y: 0, w: 10, h: 10 }]) });
  await enterEdit(page);
  await page.locator('[data-tile-id="a"]').click();
  const h = (await page.getByTestId('handle-e').boundingBox())!;
  const g = await grid(page);
  await drag(page, [h.x + h.width / 2, h.y + h.height / 2], [h.x + h.width / 2 + 5 * g.u, h.y + h.height / 2]);
  await expectBox(page, '[data-tile-id="a"]', g.box(0, 0, 15, 10));
});

test('double click in edit mode opens the dialog and does not launch', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a' }]) });
  await enterEdit(page);
  await page.locator('[data-tile-id="a"]').dblclick();
  await expect(page.getByTestId('tile-dialog')).toBeVisible();
  expect(await calls(page, 'launch')).toEqual([]);
});

test('横長のパネル: グリッドは領域いっぱいに伸び、ドラッグで作るグリッドの目盛りも横と縦で別に数える', async ({ page }) => {
  await page.setViewportSize({ width: 1640, height: 700 });
  await openPanel(page, { config: configWith([]) });
  const box = (await page.getByTestId('panel').boundingBox())!;
  expect(box.width).toBeCloseTo(1600, 0);
  expect(box.height).toBeCloseTo(700 - 168 - 40 - 40, 0);
  await enterEdit(page);
  const g = await grid(page);
  await drag(page, g.pt(10.5, 10.5), g.pt(29.5, 39.5));
  const saved = (await calls(page, 'saveConfig')).at(-1)![0] as Config;
  expect(saved.tiles[0]).toMatchObject({ x: 10, y: 10, w: 20, h: 30 });
});
