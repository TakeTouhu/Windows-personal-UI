import { expect, test } from '@playwright/test';
import type { Config, Tile } from '../../src/shared/types';
import { calls, configWith, drag, emit, enterEdit, grid, lastSaved, openPanel } from './fixtures';

// アプリ 1, 設定(SYS) 1, ダウンロード(DIR) 1, URL 1
const MIXED: Partial<Tile>[] = [
  { id: 'app', x: 0, y: 0, w: 20, h: 20, label: 'エディター', target: { kind: 'app', appId: 'Editor.App', name: 'Editor' } },
  { id: 'sys', x: 20, y: 0, w: 20, h: 20, label: '設定', target: { kind: 'system', presetId: 'settings-home' } },
  { id: 'dir', x: 40, y: 0, w: 20, h: 20, label: 'ダウンロード', target: { kind: 'system', presetId: 'downloads' } },
  { id: 'url', x: 0, y: 20, w: 20, h: 20, label: 'GitHub', target: { kind: 'url', url: 'https://github.com/' } },
];

const dimmed = (page: import('@playwright/test').Page) =>
  page.locator('[data-testid=tile]').evaluateAll((els) => els.filter((e) => e.getAttribute('data-dim') === 'true').map((e) => e.getAttribute('data-tile-id')).sort());

test('種類タブと検索を組み合わせて絞り込み、外れたタイルは薄くなりクリックしても起動しない', async ({ page }) => {
  await openPanel(page, { config: configWith(MIXED) });
  await expect(page.getByTestId('item-count')).toHaveText('4 ITEMS');
  await expect(page.getByTestId('cat-all')).toHaveAttribute('aria-selected', 'true');

  await page.getByTestId('cat-system').click();
  await expect(page.getByTestId('cat-system')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('cat-all')).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByTestId('item-count')).toHaveText('1 ITEMS');
  expect(await dimmed(page)).toEqual(['app', 'dir', 'url']);

  await page.locator('[data-tile-id="app"]').dblclick();
  expect(await calls(page, 'launch')).toEqual([]);

  // ダウンロードは中身で分けるのでファイル・フォルダーのタブに入る
  await page.getByTestId('cat-files').click();
  expect(await dimmed(page)).toEqual(['app', 'sys', 'url']);

  // タブと検索の組み合わせ: すべて + 「github.com」 → URL だけ（登録先の URL でも当たる）
  await page.getByTestId('cat-all').click();
  await page.getByTestId('search-input').fill('github.com');
  await expect(page.getByTestId('item-count')).toHaveText('1 ITEMS');
  expect(await dimmed(page)).toEqual(['app', 'dir', 'sys']);
  await page.getByTestId('cat-app').click();
  await expect(page.getByTestId('item-count')).toHaveText('0 ITEMS');
  expect(await dimmed(page)).toEqual(['app', 'dir', 'sys', 'url']);
});

test('Ctrl+K で検索欄へ、Enter で一番上の一致を起動、Esc で消して抜ける', async ({ page }) => {
  await openPanel(page, { config: configWith(MIXED) });
  await page.keyboard.press('Control+k');
  await expect(page.getByTestId('search-input')).toBeFocused();
  // 「hub」は GitHub だけに当たる（左上のエディターではなく、2 段目の GitHub を起動する）
  await page.keyboard.type('hub');
  await page.keyboard.press('Enter');
  expect(await calls(page, 'launch')).toEqual([['url']]);
  // 「o」は エディター（アプリ名 Editor）と GitHub（URL）に当たる。一番上・一番左は エディター
  await page.getByTestId('search-input').fill('o');
  await page.keyboard.press('Enter');
  expect(await calls(page, 'launch')).toEqual([['url'], ['app']]);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('search-input')).toHaveValue('');
  await expect(page.getByTestId('search-input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('search-input')).not.toBeFocused();
  expect(await calls(page, 'minimize')).toEqual([]);
});

test('検索で当たるものがなければ Enter でも何も起動しない', async ({ page }) => {
  await openPanel(page, { config: configWith(MIXED) });
  await page.getByTestId('search-input').fill('zzz');
  await page.getByTestId('search-input').press('Enter');
  expect(await calls(page, 'launch')).toEqual([]);
});

test('日本語入力の変換確定の Enter と取り消しの Esc では何もしない', async ({ page }) => {
  await openPanel(page, { config: configWith(MIXED) });
  const input = page.getByTestId('search-input');
  await input.fill('せってい');
  for (const key of ['Enter', 'Escape']) {
    await input.evaluate((el, k) => {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, isComposing: true }));
    }, key);
  }
  expect(await calls(page, 'launch')).toEqual([]);
  await expect(input).toHaveValue('せってい');
  await expect(input).toBeFocused();
});

test('追加: 空いている 1x1 の場所にグリッドを作って登録ダイアログを開き、キャンセルで消える', async ({ page }) => {
  await openPanel(page, { config: configWith(MIXED) });
  await page.getByTestId('add-tile').click();
  await expect(page.getByTestId('tile-dialog')).toBeVisible();
  await expect(page.getByTestId('tile')).toHaveCount(5);
  const added = (await lastSaved(page)).tiles.at(-1)!;
  expect(added).toMatchObject({ x: 60, y: 0, w: 20, h: 20, target: null });
  await page.getByTestId('dialog-cancel').click();
  await expect(page.getByTestId('tile-dialog')).toBeHidden();
  await expect(page.getByTestId('tile')).toHaveCount(4);
  expect((await lastSaved(page)).tiles.map((t) => t.id)).toEqual(['app', 'sys', 'dir', 'url']);
});

test('追加したグリッドは Esc で閉じても消え、保存すれば残る', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await page.getByTestId('add-tile').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tile')).toHaveCount(0);

  await page.getByTestId('add-tile').click();
  await page.getByTestId('tab-url').click();
  await page.getByTestId('url-input').fill('https://example.com/');
  await page.getByTestId('dialog-save').click();
  await expect(page.getByTestId('tile')).toHaveCount(1);
  expect((await lastSaved(page)).tiles[0]).toMatchObject({ x: 0, y: 0, w: 20, h: 20, target: { kind: 'url', url: 'https://example.com/' } });
});

test('追加: 空きがなければ「空いている場所がありません。配置を編集で場所を空けてください」', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'full', x: 0, y: 0, w: 80, h: 60 }]) });
  await page.getByTestId('add-tile').click();
  await expect(page.getByTestId('toast')).toHaveText('空いている場所がありません。配置を編集で場所を空けてください');
  await expect(page.getByTestId('toast')).toHaveAttribute('data-error', 'true');
  await expect(page.getByTestId('tile-dialog')).toHaveCount(0);
});

test('編集モードでドラッグして作ったグリッドも、キャンセルすると消える', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await enterEdit(page);
  const g = await grid(page);
  await drag(page, g.pt(10, 10), g.pt(22, 20));
  await expect(page.getByTestId('tile-dialog')).toBeVisible();
  await page.getByTestId('dialog-cancel').click();
  await expect(page.getByTestId('tile')).toHaveCount(0);
  expect((await lastSaved(page)).tiles).toEqual([]);
});

test('既存のグリッドの登録ダイアログをキャンセルしても、グリッドは消えない', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', target: null }]) });
  await enterEdit(page);
  await page.locator('[data-tile-id="a"]').dblclick();
  await page.getByTestId('dialog-cancel').click();
  await expect(page.getByTestId('tile')).toHaveCount(1);
});

test('配置を編集: 3 行目が案内に変わり、絞り込みは解除される', async ({ page }) => {
  await openPanel(page, { config: configWith(MIXED) });
  await page.getByTestId('cat-url').click();
  await page.getByTestId('search-input').fill('git');
  expect((await dimmed(page)).length).toBe(3);
  await page.getByTestId('edit-toggle').click();
  await expect(page.getByTestId('edit-toggle')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('edit-banner')).toContainText('編集モード');
  await expect(page.getByTestId('cat-all')).toHaveCount(0);
  await expect(page.getByTestId('search-input')).toHaveValue('');
  await expect(page.getByTestId('search-input')).toBeDisabled();
  expect(await dimmed(page)).toEqual([]);
  // もう一度押すと抜ける
  await page.getByTestId('edit-toggle').click();
  await expect(page.getByTestId('edit-banner')).toHaveCount(0);
  await expect(page.getByTestId('cat-all')).toHaveAttribute('aria-selected', 'true');
});

test('ピン: 押すと settings.alwaysOnTop が保存され、aria-pressed が変わる', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  const pin = page.getByTestId('pin-toggle');
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  expect((await lastSaved(page)).settings.alwaysOnTop).toBe(true);
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  expect((await lastSaved(page)).settings.alwaysOnTop).toBe(false);
});

test('最小化・閉じる・設定のボタンが本体の API を呼ぶ', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await expect(page.getByTestId('brand')).toContainText('MY PANEL');
  await page.getByTestId('window-minimize').click();
  expect(await calls(page, 'minimize')).toEqual([[]]);
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  await page.getByTestId('settings-close').click();
  await page.getByTestId('window-close').click();
  expect(await calls(page, 'close')).toEqual([[]]);
});

test('下の帯に CPU・メモリとパネル用ホットキー（Ctrl + Alt + Space）が出る', async ({ page }) => {
  await openPanel(page, { config: configWith([]), stats: { cpu: 18, memUsed: 11.4 * 1024 ** 3, memTotal: 32 * 1024 ** 3 } });
  await expect(page.getByTestId('stats')).toHaveText('CPU 18% · RAM 11.4 / 32 GB');
  await expect(page.locator('.statusbar .sym').first()).toHaveText('memory');
  await expect(page.getByTestId('panel-hotkey')).toHaveText('Ctrl + Alt + Space');
  await expect(page.getByTestId('toast')).toHaveCount(0);
  await expect(page.getByTestId('status-hint')).toHaveText('グリッドをダブルクリックで起動');
});

test('CPU・メモリは 2 秒ごとに取り直し、最小化中は止める', async ({ page }) => {
  await page.clock.install();
  await openPanel(page, { config: configWith([]) });
  await page.clock.runFor(100);
  const n0 = (await calls(page, 'getStats')).length;
  await page.clock.runFor(4_100);
  const n1 = (await calls(page, 'getStats')).length;
  expect(n1 - n0).toBe(2);
  await emit(page, { type: 'hidden' });
  await page.clock.runFor(10_000);
  expect((await calls(page, 'getStats')).length).toBe(n1);
  await emit(page, { type: 'shown' });
  await page.clock.runFor(100);
  expect((await calls(page, 'getStats')).length).toBeGreaterThan(n1);
});

test('起動したら「〇〇を起動しました」、失敗は赤で理由', async ({ page }) => {
  await openPanel(page, { config: configWith(MIXED) });
  await page.locator('[data-tile-id="sys"]').dblclick();
  await expect(page.getByTestId('toast')).toHaveText('設定を起動しました');
  await expect(page.getByTestId('toast')).toHaveAttribute('data-error', 'false');
});

test('起動に失敗したら理由を赤で出す', async ({ page }) => {
  await openPanel(page, { config: configWith(MIXED), launchResult: { ok: false, error: 'ENOENT' } });
  await page.locator('[data-tile-id="sys"]').dblclick();
  await expect(page.getByTestId('toast')).toHaveText('起動できませんでした: ENOENT');
  await expect(page.getByTestId('toast')).toHaveAttribute('data-error', 'true');
});

test('続けて出たメッセージは 1 件ずつ、4 秒ずつ出る', async ({ page }) => {
  await page.clock.install();
  await openPanel(page, {
    config: configWith([{ id: 'a', hotkey: 'Control+Alt+K' }]),
    notice: 'お知らせ',
    hotkeyStatus: { panel: false, failedTileIds: ['a'] },
  });
  await expect(page.getByTestId('toast')).toHaveText('お知らせ');
  await page.clock.runFor(4_100);
  await expect(page.getByTestId('toast')).toHaveText('ホットキー「Ctrl + Alt + Space」を登録できませんでした（他のアプリが使用中の可能性があります）');
  await expect(page.getByTestId('toast')).toHaveAttribute('data-error', 'true');
  await page.clock.runFor(4_100);
  await expect(page.getByTestId('toast')).toHaveText('ホットキー「Ctrl + Alt + K」を登録できませんでした（他のアプリが使用中の可能性があります）');
  await page.clock.runFor(30_000);
  await expect(page.getByTestId('toast')).toHaveText('ホットキー「Ctrl + Alt + K」を登録できませんでした（他のアプリが使用中の可能性があります）');
});

test('上の帯は 720px の幅でも 1 行に収まる', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 758 });
  await openPanel(page, { config: configWith(MIXED) });
  for (const id of ['brand', 'pin-toggle', 'window-close', 'search-input', 'add-tile', 'cat-url', 'item-count']) {
    const b = (await page.getByTestId(id).boundingBox())!;
    expect(b.x + b.width, id).toBeLessThanOrEqual(720);
    expect(b.y + b.height, id).toBeLessThanOrEqual(168);
  }
  for (const id of ['cat-all', 'cat-files']) {
    const b = (await page.getByTestId(id).boundingBox())!;
    expect(b.height, id).toBeLessThan(40); // 折り返していない
  }
});
