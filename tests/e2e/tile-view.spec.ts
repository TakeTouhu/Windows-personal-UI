import { expect, test } from '@playwright/test';
import type { Target } from '../../src/shared/types';
import { configWith, openPanel } from './fixtures';

const SETTINGS: Target = { kind: 'system', presetId: 'settings-home' };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const tile = (id: string) => `[data-tile-id="${id}"]`;

test('タイルは本体のアイコン、種類ラベル、名前、補足を出す', async ({ page }) => {
  await openPanel(page, {
    config: configWith([{ id: 'a', x: 0, y: 0, w: 20, h: 20, label: '設定', target: SETTINGS }]),
    tileInfo: { [JSON.stringify(SETTINGS)]: { icon: PNG, isDir: null, location: null } },
  });
  await expect(page.locator(tile('a'))).toHaveAttribute('data-layout', 'normal');
  await expect(page.locator(`${tile('a')} [data-testid=tile-icon] img`)).toHaveAttribute('src', PNG);
  await expect(page.locator(`${tile('a')} [data-testid=tile-kind]`)).toHaveText('SYS');
  await expect(page.locator(`${tile('a')} [data-testid=tile-label]`)).toHaveText('設定');
  await expect(page.locator(`${tile('a')} [data-testid=tile-sub]`)).toHaveText('Win + I');
});

test('アイコンが取れないときは種類の記号（絵文字・頭文字ではない）', async ({ page }) => {
  const url: Target = { kind: 'url', url: 'https://github.com/' };
  const file: Target = { kind: 'path', path: 'C:\\work\\メモ.txt' };
  await openPanel(page, {
    config: configWith([
      { id: 'u', x: 0, y: 0, w: 20, h: 20, label: 'GitHub', target: url },
      { id: 'f', x: 20, y: 0, w: 20, h: 20, label: 'メモ', target: file },
      { id: 's', x: 40, y: 0, w: 20, h: 20, label: '設定', target: SETTINGS },
    ]),
  });
  const sym = (id: string) => page.locator(`${tile(id)} [data-testid=tile-icon] .sym`);
  await expect(sym('u')).toHaveText('language');
  await expect(sym('f')).toHaveText('description');
  await expect(sym('s')).toHaveText('settings');
  await expect(page.locator(`${tile('u')} [data-testid=tile-kind]`)).toHaveText('URL');
  await expect(page.locator(`${tile('u')} [data-testid=tile-sub]`)).toHaveText('github.com');
  await expect(page.locator(`${tile('f')} [data-testid=tile-kind]`)).toHaveText('FILE');
  await expect(page.locator('[data-testid=tile-icon] img')).toHaveCount(0);
});

test('本体がフォルダーと答えたパスは DIR で、補足はパス', async ({ page }) => {
  const dir: Target = { kind: 'path', path: 'C:\\work\\v1.2' };
  await openPanel(page, {
    config: configWith([{ id: 'd', x: 0, y: 0, w: 20, h: 20, label: 'v1.2', target: dir }]),
    tileInfo: { [JSON.stringify(dir)]: { icon: null, isDir: true, location: null } },
  });
  await expect(page.locator(`${tile('d')} [data-testid=tile-kind]`)).toHaveText('DIR');
  await expect(page.locator(`${tile('d')} [data-testid=tile-icon] .sym`)).toHaveText('folder');
  await expect(page.locator(`${tile('d')} [data-testid=tile-sub]`)).toHaveText('C:\\work\\v1.2');
});

test('2x2 のタイルはホットキーを下の線の下に出す', async ({ page }) => {
  await openPanel(page, {
    config: configWith([{ id: 'big', x: 0, y: 0, w: 40, h: 40, label: 'エディター', hotkey: 'Control+Alt+V', target: { kind: 'app', appId: 'E', name: 'Editor' } }]),
  });
  await expect(page.locator(tile('big'))).toHaveAttribute('data-layout', 'large');
  const hk = page.locator(`${tile('big')} [data-testid=tile-hotkey]`);
  await expect(hk).toHaveText('Ctrl + Alt + V');
  // 補足にはホットキーを重ねて出さない
  await expect(page.locator(`${tile('big')} [data-testid=tile-sub]`)).toHaveText('アプリ');
  const label = (await page.locator(`${tile('big')} [data-testid=tile-label]`).boundingBox())!;
  const hkBox = (await hk.boundingBox())!;
  expect(hkBox.y).toBeGreaterThan(label.y + label.height);
  const line = await page.locator(`${tile('big')} .tile-foot`).evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(line).toBe('rgb(198, 198, 198)');
});

test('ホットキーのない大きいタイルには、下の行に呼び出し方を出す', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'big', x: 0, y: 0, w: 40, h: 40, label: '電卓', trigger: 'single', target: SETTINGS }]) });
  await expect(page.locator(`${tile('big')} [data-testid=tile-hotkey]`)).toHaveCount(0);
  await expect(page.locator(`${tile('big')} .tile-foot`)).toContainText('クリックで起動');
});

test('大きさに合わせて並べ方が変わる: 小さいとアイコンだけ、横長は横並び', async ({ page }) => {
  await openPanel(page, {
    config: configWith([
      { id: 'tiny', x: 0, y: 0, w: 6, h: 6, label: '小さい', target: SETTINGS },
      { id: 'wide', x: 10, y: 0, w: 40, h: 12, label: '横長', target: SETTINGS },
      { id: 'cmp', x: 60, y: 0, w: 16, h: 12, label: '小', target: SETTINGS },
    ]),
  });
  await expect(page.locator(tile('tiny'))).toHaveAttribute('data-layout', 'icon');
  await expect(page.locator(`${tile('tiny')} [data-testid=tile-label]`)).toHaveCount(0);
  await expect(page.locator(`${tile('tiny')} .tile-body`)).toHaveAttribute('title', '小さい');
  await expect(page.locator(tile('wide'))).toHaveAttribute('data-layout', 'wide');
  const icon = (await page.locator(`${tile('wide')} [data-testid=tile-icon]`).boundingBox())!;
  const label = (await page.locator(`${tile('wide')} [data-testid=tile-label]`).boundingBox())!;
  const kind = (await page.locator(`${tile('wide')} [data-testid=tile-kind]`).boundingBox())!;
  expect(label.x).toBeGreaterThan(icon.x + icon.width);
  expect(kind.x).toBeGreaterThan(label.x);
  expect(Math.abs(icon.y + icon.height / 2 - (label.y + label.height / 2))).toBeLessThan(16);
  await expect(page.locator(tile('cmp'))).toHaveAttribute('data-layout', 'compact');
  await expect(page.locator(`${tile('cmp')} [data-testid=tile-label]`)).toHaveText('小');
  await expect(page.locator(`${tile('cmp')} [data-testid=tile-sub]`)).toHaveCount(0);
});

test('未登録のグリッドは点線で「未設定」と出す', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'e', x: 0, y: 0, w: 20, h: 20, label: '新しいグリッド', target: null }]) });
  await expect(page.locator(`${tile('e')} .tile-body`)).toHaveCSS('border-top-style', 'dashed');
  await expect(page.locator(`${tile('e')} [data-testid=tile-sub]`)).toHaveText('未設定');
  await expect(page.locator(`${tile('e')} [data-testid=tile-kind]`)).toHaveCount(0);
});

test('マウスを乗せると線が黒く、地が #F3F3F3 になる', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', x: 0, y: 0, w: 20, h: 20, target: SETTINGS }]) });
  const body = page.locator(`${tile('a')} .tile-body`);
  await expect(body).toHaveCSS('border-top-color', 'rgb(198, 198, 198)');
  await page.locator(tile('a')).hover();
  await expect(body).toHaveCSS('border-top-color', 'rgb(0, 0, 0)');
  await expect(body).toHaveCSS('background-color', 'rgb(243, 243, 243)');
});
