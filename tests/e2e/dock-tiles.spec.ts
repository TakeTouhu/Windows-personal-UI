import { expect, test, type Page } from '@playwright/test';
import { calls, configWith, drag, emit, enterEdit, expectBox, grid, openPanel } from './fixtures';

const calc = { kind: 'system' as const, presetId: 'calc' };
const dockTile = { id: 'a', x: 0, y: 0, w: 20, h: 20, label: '電卓', target: calc, display: 'dock' as const, dock: {} };
const launchTile = { id: 'b', x: 20, y: 0, w: 20, h: 20, label: 'メモ帳', target: { kind: 'system' as const, presetId: 'notepad' } };

const placeholder = (page: Page) => page.locator('[data-tile-id="a"] [data-testid="dock-placeholder"]');

test('パネル上に表示するグリッドは、状態に合わせた文言を出す', async ({ page }) => {
  await openPanel(page, { config: configWith([dockTile, launchTile]), dockStates: { a: 'starting' } });
  await expect(placeholder(page)).toHaveAttribute('data-state', 'starting');
  await expect(page.locator('[data-tile-id="a"] [data-testid="dock-status"]')).toHaveText('起動しています…');
  await expect(page.locator('[data-tile-id="b"] [data-testid="dock-placeholder"]')).toHaveCount(0);
  const cases: [string, string | null][] = [
    ['closed', '閉じられています'],
    ['missing', '窓が見つかりません'],
    ['failed', '表示できませんでした'],
    ['taken', 'この窓は別のグリッドに表示中です'],
    ['docked', null],
  ];
  for (const [state, text] of cases) {
    await emit(page, { type: 'dock-state', states: { a: state as never }, notice: null });
    await expect(placeholder(page)).toHaveAttribute('data-state', state);
    if (text) await expect(page.locator('[data-tile-id="a"] [data-testid="dock-status"]')).toHaveText(text);
    else await expect(page.locator('[data-tile-id="a"] [data-testid="dock-status"]')).toHaveCount(0);
  }
});

test('閉じた・見つからない・失敗した・ほかのグリッドに取られたグリッドは「開く」で開き直せる。貼り付け中は出ない', async ({ page }) => {
  await openPanel(page, { config: configWith([dockTile]), dockStates: { a: 'docked' } });
  await expect(page.getByTestId('dock-open')).toHaveCount(0);
  for (const state of ['closed', 'missing', 'failed', 'taken'] as const) {
    await emit(page, { type: 'dock-state', states: { a: state }, notice: null });
    await expect(page.getByTestId('dock-open')).toHaveText('開く');
  }
  await page.getByTestId('dock-open').click();
  expect(await calls(page, 'launch')).toEqual([['a']]);
});

test('貼り付けたグリッドはクリックやダブルクリックでは起動しない', async ({ page }) => {
  await openPanel(page, { config: configWith([dockTile, { ...dockTile, id: 'c', x: 40, trigger: 'single' }]), dockStates: { a: 'docked', c: 'docked' } });
  await page.locator('[data-tile-id="a"]').dblclick();
  await page.locator('[data-tile-id="c"]').click();
  expect(await calls(page, 'launch')).toEqual([]);
});

test('はみ出しなどのお知らせは下の帯に出る', async ({ page }) => {
  await openPanel(page, { config: configWith([dockTile]) });
  await emit(page, { type: 'dock-state', states: { a: 'docked' }, notice: '電卓はグリッドより大きいため、はみ出しています' });
  await expect(page.getByTestId('toast')).toHaveText('電卓はグリッドより大きいため、はみ出しています');
});

test('編集モード・ダイアログ・設定の間は、貼り付けた窓を隠すよう頼む（同じ値は続けて送らない）', async ({ page }) => {
  await openPanel(page, { config: configWith([dockTile]) });
  const blocked = async () => (await calls(page, 'setDockBlocked')).map((c) => c[0]);
  await expect.poll(blocked).toEqual([false]);
  await enterEdit(page);
  await expect.poll(blocked).toEqual([false, true]);
  await page.locator('[data-tile-id="a"]').dblclick();
  await page.getByTestId('tile-dialog').waitFor();
  await page.getByTestId('dialog-cancel').click();
  await expect.poll(blocked).toEqual([false, true]);
  await page.getByTestId('toolbar-done').click();
  await expect.poll(blocked).toEqual([false, true, false]);
  await page.getByTestId('open-settings').click();
  await expect.poll(blocked).toEqual([false, true, false, true]);
  await page.getByTestId('settings-close').click();
  await expect.poll(blocked).toEqual([false, true, false, true, false]);
});

test('検索で絞り込んでも、隠すようには頼まない', async ({ page }) => {
  await openPanel(page, { config: configWith([dockTile, launchTile]) });
  await page.getByTestId('search-input').fill('メモ');
  await page.waitForTimeout(100);
  expect((await calls(page, 'setDockBlocked')).map((c) => c[0])).toEqual([false]);
});

test('入りきらないグリッドは「入りきりません」と、どうすればよいかを出す（「開く」は出ない）', async ({ page }) => {
  await openPanel(page, { config: configWith([dockTile]), dockStates: { a: 'nospace' } });
  await expect(placeholder(page)).toHaveAttribute('data-state', 'nospace');
  await expect(page.locator('[data-tile-id="a"] [data-testid="dock-status"]')).toHaveText('入りきりません');
  await expect(page.locator('[data-tile-id="a"] [data-testid="dock-note"]')).toHaveText('パネルを広げるか、まわりを空けてください');
  await expect(page.getByTestId('dock-open')).toHaveCount(0);
});

test('本体がグリッドを広げたら（tiles）、画面の配置も変わる', async ({ page }) => {
  await openPanel(page, { config: configWith([dockTile]) });
  await emit(page, { type: 'tiles', tiles: configWith([{ ...dockTile, w: 28, h: 45 }]).tiles });
  await expectBox(page, '[data-tile-id="a"]', (await grid(page)).box(0, 0, 28, 45));
});

test.describe('アプリの最小の大きさより小さくできない（960×938 のパネルで 28×45 目盛り）', () => {
  const sized = { ...dockTile, w: 28, h: 45, dock: { min: { width: 306, height: 493 } } };
  const refused = async (page: Page) => {
    await expect(page.getByTestId('toast')).toHaveText('アプリの最小の大きさより小さくできません');
    expect(await calls(page, 'saveConfig')).toEqual([]);
  };

  test('1×1 にできない', async ({ page }) => {
    await openPanel(page, { config: configWith([sized]) });
    await enterEdit(page);
    await page.locator('[data-tile-id="a"]').click();
    await page.getByTestId('quick-1x1').click();
    await refused(page);
  });

  test('ドラッグで小さくできない', async ({ page }) => {
    await openPanel(page, { config: configWith([sized]) });
    await enterEdit(page);
    await page.locator('[data-tile-id="a"]').click();
    const h = (await page.getByTestId('handle-e').boundingBox())!;
    const g = await grid(page);
    await drag(page, [h.x + h.width / 2, h.y + h.height / 2], [h.x + h.width / 2 - 5 * g.u, h.y + h.height / 2]);
    await refused(page);
    await expectBox(page, '[data-tile-id="a"]', g.box(0, 0, 28, 45));
  });

  test('小さいグリッドとサイズを合わせられない', async ({ page }) => {
    await openPanel(page, { config: configWith([sized, { id: 'c', x: 40, y: 0, w: 20, h: 15 }]) });
    await enterEdit(page);
    await page.locator('[data-tile-id="a"]').click();
    await page.getByTestId('toolbar-match').click();
    await page.locator('[data-tile-id="c"]').click();
    await page.getByTestId('match-mode-both').click();
    await refused(page);
  });

  test('大きくするのはかまわない', async ({ page }) => {
    await openPanel(page, { config: configWith([sized]) });
    await enterEdit(page);
    await page.locator('[data-tile-id="a"]').click();
    const h = (await page.getByTestId('handle-e').boundingBox())!;
    const g = await grid(page);
    await drag(page, [h.x + h.width / 2, h.y + h.height / 2], [h.x + h.width / 2 + 5 * g.u, h.y + h.height / 2]);
    await expectBox(page, '[data-tile-id="a"]', g.box(0, 0, 33, 45));
  });
});

test.describe('入りきらない（最小より小さい）グリッドも、動かしたり大きくしたりはできる', () => {
  const small = { ...dockTile, dock: { min: { width: 306, height: 493 } } };

  test('空いている場所へ動かせる', async ({ page }) => {
    await openPanel(page, { config: configWith([small]), dockStates: { a: 'nospace' } });
    await enterEdit(page);
    const g = await grid(page);
    await drag(page, g.pt(10, 10), g.pt(40, 10));
    const saved = (await calls(page, 'saveConfig')).at(-1)![0] as { tiles: { x: number; w: number }[] };
    expect(saved.tiles[0]).toMatchObject({ x: 30, w: 20 });
  });

  test('少しずつ大きくできる（まだ最小に届かなくても）', async ({ page }) => {
    await openPanel(page, { config: configWith([small]), dockStates: { a: 'nospace' } });
    await enterEdit(page);
    await page.locator('[data-tile-id="a"]').click();
    const h = (await page.getByTestId('handle-e').boundingBox())!;
    const g = await grid(page);
    await drag(page, [h.x + h.width / 2, h.y + h.height / 2], [h.x + h.width / 2 + 5 * g.u, h.y + h.height / 2]);
    await expectBox(page, '[data-tile-id="a"]', g.box(0, 0, 25, 20));
  });
});

test('縮小表示（zoom 0.8）のパネルでは、最小の大きさを縮小率で換算する（35×55 目盛りより小さくできない）', async ({ page }) => {
  const sized = { ...dockTile, w: 35, h: 55, dock: { min: { width: 306, height: 493 } } };
  await openPanel(page, { config: configWith([sized]), zoom: 0.8 });
  await enterEdit(page);
  await page.locator('[data-tile-id="a"]').click();
  const h = (await page.getByTestId('handle-e').boundingBox())!;
  const g = await grid(page);
  // 28 目盛りは等倍なら足りるが、縮小表示では足りない
  await drag(page, [h.x + h.width / 2, h.y + h.height / 2], [h.x + h.width / 2 - 7 * g.u, h.y + h.height / 2]);
  await expect(page.getByTestId('toast')).toHaveText('アプリの最小の大きさより小さくできません');
  expect(await calls(page, 'saveConfig')).toEqual([]);
});
