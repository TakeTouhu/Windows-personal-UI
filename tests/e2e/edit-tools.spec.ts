import { expect, test, type Page } from '@playwright/test';
import type { MatchMode } from '../../src/shared/layout';
import type { Tile } from '../../src/shared/types';
import { calls, configWith, dropFile, enterEdit, expectBox, grid, lastSaved, openPanel } from './fixtures';

async function matchFlow(page: Page, tiles: Partial<Tile>[], mode: MatchMode) {
  await openPanel(page, { config: configWith(tiles) });
  await enterEdit(page);
  await page.locator('[data-tile-id="a"]').click();
  await page.getByTestId('toolbar-match').click();
  await expect(page.getByTestId('match-hint')).toBeVisible();
  await page.locator('[data-tile-id="c"]').click();
  await page.getByTestId(`match-mode-${mode}`).click();
}

const A = { id: 'a', x: 0, y: 0, w: 10, h: 10 };
const C = { id: 'c', x: 0, y: 20, w: 20, h: 15 };

test('match size: both', async ({ page }) => {
  await matchFlow(page, [A, C], 'both');
  await expectBox(page, '[data-tile-id="a"]', (await grid(page)).box(0, 0, 20, 15));
  expect((await lastSaved(page)).tiles[0]).toMatchObject({ x: 0, y: 0, w: 20, h: 15 });
});

test('match size: width only', async ({ page }) => {
  await matchFlow(page, [A, C], 'width');
  await expectBox(page, '[data-tile-id="a"]', (await grid(page)).box(0, 0, 20, 10));
});

test('match size: height only', async ({ page }) => {
  await matchFlow(page, [A, C], 'height');
  await expectBox(page, '[data-tile-id="a"]', (await grid(page)).box(0, 0, 10, 15));
});

test('match size refused when it would overlap', async ({ page }) => {
  await matchFlow(page, [A, { id: 'b', x: 12, y: 0, w: 5, h: 5 }, C], 'both');
  await expect(page.getByTestId('toast')).toHaveText('ほかのグリッドと重なるため、サイズを合わせられません');
  expect((await page.locator('[data-tile-id="a"]').boundingBox())!.width).toBeCloseTo(10 * (await grid(page)).u, 0);
  expect(await calls(page, 'saveConfig')).toEqual([]);
});

test('match size refused when it would leave the panel', async ({ page }) => {
  await matchFlow(page, [{ ...A, x: 70 }, C], 'both');
  await expect(page.getByTestId('toast')).toHaveText('パネルからはみ出すため、サイズを合わせられません');
  expect((await page.locator('[data-tile-id="a"]').boundingBox())!.width).toBeCloseTo(10 * (await grid(page)).u, 0);
});

test('Esc cancels match mode', async ({ page }) => {
  await openPanel(page, { config: configWith([A, C]) });
  await enterEdit(page);
  await page.locator('[data-tile-id="a"]').click();
  await page.getByTestId('toolbar-match').click();
  await expect(page.getByTestId('match-hint')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('match-hint')).toBeHidden();
  await page.locator('[data-tile-id="c"]').click();
  await expect(page.getByTestId('match-mode-both')).toHaveCount(0);
  expect((await page.locator('[data-tile-id="a"]').boundingBox())!.width).toBeCloseTo(10 * (await grid(page)).u, 0);
});

test('match and delete need a selection', async ({ page }) => {
  await openPanel(page, { config: configWith([A]) });
  await enterEdit(page);
  await expect(page.getByTestId('toolbar-match')).toBeDisabled();
  await expect(page.getByTestId('toolbar-delete')).toBeDisabled();
  await expect(page.getByTestId('toolbar-done')).toBeEnabled();
});

test('delete removes the selected tile and saves', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a' }]) });
  await enterEdit(page);
  await page.locator('[data-tile-id="a"]').click();
  await page.getByTestId('toolbar-delete').click();
  await expect(page.getByTestId('tile')).toHaveCount(0);
  expect((await lastSaved(page)).tiles).toEqual([]);
});

test('dropping a file on empty space creates a 6x6 path tile there', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await dropFile(page, (await grid(page)).pt(30.5, 30.5), 'メモ 1.txt');
  await expect(page.getByTestId('tile')).toHaveCount(1);
  expect((await lastSaved(page)).tiles[0]).toMatchObject({
    x: 30, y: 30, w: 6, h: 6, label: 'メモ 1', target: { kind: 'path', path: 'C:\\dropped\\メモ 1.txt' },
  });
});

test('dropping where it does not fit uses the first free spot', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 28, y: 28, w: 10, h: 10 }]) });
  await dropFile(page, (await grid(page)).pt(30.5, 30.5), 'a.txt');
  await expect(page.getByTestId('tile')).toHaveCount(2);
  expect((await lastSaved(page)).tiles[1]).toMatchObject({ x: 0, y: 0, w: 6, h: 6, label: 'a' });
});

test('1×1 / 2×1 / 2×2 で選んだグリッドの大きさをすぐ変え、保存する', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 10, y: 10, w: 20, h: 20 }]) });
  await enterEdit(page);
  await expect(page.getByTestId('quick-1x1')).toHaveCount(0); // 選ぶまでは出ない
  await page.locator('[data-tile-id="a"]').click();
  await expect(page.getByTestId('quick-1x1')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('quick-2x1')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('quick-2x1').click();
  expect((await lastSaved(page)).tiles[0]).toMatchObject({ x: 10, y: 10, w: 40, h: 20 });
  await expectBox(page, '[data-tile-id="a"]', (await grid(page)).box(10, 10, 40, 20));
  await expect(page.getByTestId('quick-2x1')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('quick-2x2').click();
  expect((await lastSaved(page)).tiles[0]).toMatchObject({ x: 10, y: 10, w: 40, h: 40 });
  // 選択はそのまま（ボタンを押してもグリッドの移動にならない）
  await expect(page.locator('[data-tile-id="a"]')).toHaveAttribute('data-selected', 'true');
});

test('右端のグリッドを 2×1 にすると、はみ出さない位置までずらす', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 60, y: 0, w: 20, h: 20 }]) });
  await enterEdit(page);
  await page.locator('[data-tile-id="a"]').click();
  await page.getByTestId('quick-2x1').click();
  expect((await lastSaved(page)).tiles[0]).toMatchObject({ x: 40, y: 0, w: 40, h: 20 });
});

test('重なるときは変えず、下の帯に理由を出す', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 0, y: 0, w: 20, h: 20 }, { id: 'b', x: 20, y: 0, w: 20, h: 20 }]) });
  await enterEdit(page);
  await page.locator('[data-tile-id="a"]').click();
  await page.getByTestId('quick-2x1').click();
  await expect(page.getByTestId('toast')).toHaveText('ほかのグリッドと重なるため、大きさを変えられません');
  await expect(page.getByTestId('toast')).toHaveAttribute('data-error', 'true');
  expect(await calls(page, 'saveConfig')).toEqual([]);
});
