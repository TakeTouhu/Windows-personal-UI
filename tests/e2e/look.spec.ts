import { expect, test } from '@playwright/test';
import { defaultConfig } from '../../src/shared/config';
import { FOOTER_H, HEADER_H } from '../../src/shared/types';
import { configWith, openPanel } from './fixtures';

test('同梱のフォントと記号が読み込まれ、外部へ通信しない', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) external.push(r.url());
  });
  await openPanel(page, { config: defaultConfig() });
  await page.evaluate(() => document.fonts.ready);
  for (const f of ['12px "Instrument Sans"', '12px "Source Code Pro"', '16px "Wix Madefor Display"', '20px "Material Symbols Outlined"']) {
    // load は一致する @font-face を読み込んで返す。定義がなければ空の配列（OS のフォントで代用されている）
    const loaded = await page.evaluate((f) => document.fonts.load(f).then((faces) => faces.map((x) => x.status)), f);
    expect(loaded, f).toEqual(['loaded']);
  }
  expect(external).toEqual([]);
});

test('色の定義どおり: 地は白、グリッドの地は #F9F9F9、タイルの線は #C6C6C6、角は 6px', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a' }]) });
  const s = await page.evaluate(() => {
    const cs = (sel: string) => getComputedStyle(document.querySelector(sel)!);
    const body = cs('[data-tile-id="a"] .tile-body');
    return {
      app: cs('.app').backgroundColor,
      grid: cs('.grid-area').backgroundColor,
      tileBorder: body.borderTopColor,
      tileRadius: body.borderTopLeftRadius,
      tileBg: body.backgroundColor,
      text: cs('body').color,
    };
  });
  expect(s).toEqual({
    app: 'rgb(255, 255, 255)',
    grid: 'rgb(249, 249, 249)',
    tileBorder: 'rgb(198, 198, 198)',
    tileRadius: '6px',
    tileBg: 'rgb(255, 255, 255)',
    text: 'rgb(27, 27, 27)',
  });
});

test('上の帯・グリッド・下の帯の高さが定数どおりで、グリッドは 4:3', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
  expect((await box('.header')).height).toBe(HEADER_H);
  expect((await box('.statusbar')).height).toBe(FOOTER_H);
  const panel = await box('[data-testid=panel]');
  expect(Math.abs(panel.width / panel.height - 4 / 3)).toBeLessThan(0.01);
  expect(panel.width).toBe(920);
  const footer = await box('.statusbar');
  expect(footer.y + footer.height).toBeLessThanOrEqual(938);
});
