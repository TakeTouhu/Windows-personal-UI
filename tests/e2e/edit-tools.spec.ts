import { expect, test, type Page } from '@playwright/test';
import type { MatchMode } from '../../src/shared/layout';
import type { Tile } from '../../src/shared/types';
import { calls, configWith, dropFile, enterEdit, lastSaved, openPanel } from './fixtures';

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
  expect(await page.locator('[data-tile-id="a"]').boundingBox()).toEqual({ x: 0, y: 0, width: 200, height: 150 });
  expect((await lastSaved(page)).tiles[0]).toMatchObject({ x: 0, y: 0, w: 20, h: 15 });
});

test('match size: width only', async ({ page }) => {
  await matchFlow(page, [A, C], 'width');
  expect(await page.locator('[data-tile-id="a"]').boundingBox()).toEqual({ x: 0, y: 0, width: 200, height: 100 });
});

test('match size: height only', async ({ page }) => {
  await matchFlow(page, [A, C], 'height');
  expect(await page.locator('[data-tile-id="a"]').boundingBox()).toEqual({ x: 0, y: 0, width: 100, height: 150 });
});

test('match size refused when it would overlap', async ({ page }) => {
  await matchFlow(page, [A, { id: 'b', x: 12, y: 0, w: 5, h: 5 }, C], 'both');
  await expect(page.getByTestId('toast')).toHaveText('ほかのグリッドと重なるため、サイズを合わせられません');
  expect((await page.locator('[data-tile-id="a"]').boundingBox())!.width).toBe(100);
  expect(await calls(page, 'saveConfig')).toEqual([]);
});

test('match size refused when it would leave the panel', async ({ page }) => {
  await matchFlow(page, [{ ...A, x: 50 }, C], 'both');
  await expect(page.getByTestId('toast')).toHaveText('パネルからはみ出すため、サイズを合わせられません');
  expect((await page.locator('[data-tile-id="a"]').boundingBox())!.width).toBe(100);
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
  expect((await page.locator('[data-tile-id="a"]').boundingBox())!.width).toBe(100);
});

test('match and delete need a selection', async ({ page }) => {
  await openPanel(page, { config: configWith([A]) });
  await enterEdit(page);
  await expect(page.getByTestId('toolbar-match')).toBeDisabled();
  await expect(page.getByTestId('toolbar-delete')).toBeDisabled();
  await expect(page.getByTestId('toolbar-settings')).toBeEnabled();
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
  await dropFile(page, [300, 300], 'メモ 1.txt');
  await expect(page.getByTestId('tile')).toHaveCount(1);
  expect((await lastSaved(page)).tiles[0]).toMatchObject({
    x: 30, y: 30, w: 6, h: 6, label: 'メモ 1', target: { kind: 'path', path: 'C:\\dropped\\メモ 1.txt' },
  });
});

test('dropping where it does not fit uses the first free spot', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 28, y: 28, w: 10, h: 10 }]) });
  await dropFile(page, [300, 300], 'a.txt');
  await expect(page.getByTestId('tile')).toHaveCount(2);
  expect((await lastSaved(page)).tiles[1]).toMatchObject({ x: 0, y: 0, w: 6, h: 6, label: 'a' });
});
