import { expect, test } from '@playwright/test';
import { calls, configWith, lastSaved, lastSavedOrNull, openDialog, openPanel } from './fixtures';

test('system preset fills label and saves target', async ({ page }) => {
  await openDialog(page, { id: 'a', label: '新しいグリッド', target: null });
  await page.getByTestId('tab-system').click();
  await page.getByTestId('preset-settings-display').click();
  await expect(page.getByTestId('label-input')).toHaveValue('ディスプレイ');
  await page.getByTestId('dialog-save').click();
  await expect(page.getByTestId('tile-dialog')).toBeHidden();
  expect((await lastSaved(page)).tiles[0]).toMatchObject({ label: 'ディスプレイ', target: { kind: 'system', presetId: 'settings-display' } });
});

test('a label the user typed is not overwritten', async ({ page }) => {
  await openDialog(page, { id: 'a', label: '私の設定', target: null });
  await page.getByTestId('tab-system').click();
  await page.getByTestId('preset-settings-display').click();
  await expect(page.getByTestId('label-input')).toHaveValue('私の設定');
});

test('a label that matched the old target follows the new one', async ({ page }) => {
  await openDialog(page, { id: 'a', label: '電卓', target: { kind: 'system', presetId: 'calc' } });
  await page.getByTestId('preset-settings-display').click();
  await expect(page.getByTestId('label-input')).toHaveValue('ディスプレイ');
});

test('installed apps are searchable', async ({ page }) => {
  await openDialog(page, { id: 'a', label: '', target: null }, {
    apps: [
      { name: 'メモ帳', appId: 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App' },
      { name: 'Google Chrome', appId: 'Chrome', lnkPath: 'C:\\SM\\Google Chrome.lnk', exePath: 'C:\\c\\chrome.exe' },
    ],
  });
  await page.getByTestId('tab-app').click();
  await page.getByTestId('app-search').fill('chr');
  await expect(page.getByTestId('app-item')).toHaveCount(1);
  await page.getByTestId('app-item').click();
  await page.getByTestId('dialog-save').click();
  expect((await lastSaved(page)).tiles[0]).toMatchObject({
    label: 'Google Chrome',
    target: { kind: 'app', appId: 'Chrome', name: 'Google Chrome', lnkPath: 'C:\\SM\\Google Chrome.lnk', exePath: 'C:\\c\\chrome.exe' },
  });
});

test('app list shows a message when nothing is found', async ({ page }) => {
  await openDialog(page, { id: 'a', target: null }, { apps: [] });
  await page.getByTestId('tab-app').click();
  await expect(page.getByTestId('tile-dialog')).toContainText('アプリが見つかりませんでした');
});

test('browse fills a Japanese path with spaces; args are kept', async ({ page }) => {
  await openDialog(page, { id: 'a', label: '', target: null }, { pickPath: 'C:\\Users\\山田\\My Docs\\メモ 1.txt' });
  await page.getByTestId('tab-path').click();
  await page.getByTestId('browse-file').click();
  await expect(page.getByTestId('path-input')).toHaveValue('C:\\Users\\山田\\My Docs\\メモ 1.txt');
  await expect(page.getByTestId('label-input')).toHaveValue('メモ 1');
  await page.getByTestId('args-input').fill('"--x=a b"');
  await page.getByTestId('dialog-save').click();
  expect((await lastSaved(page)).tiles[0].target).toEqual({ kind: 'path', path: 'C:\\Users\\山田\\My Docs\\メモ 1.txt', args: '"--x=a b"' });
  expect(await calls(page, 'pickPath')).toEqual([['file']]);
});

test('a pasted path in quotes is saved without them', async ({ page }) => {
  await openDialog(page, { id: 'a', label: '', target: null });
  await page.getByTestId('tab-path').click();
  await page.getByTestId('path-input').fill('"C:\\Program Files\\App\\app.exe"');
  await page.getByTestId('dialog-save').click();
  expect((await lastSaved(page)).tiles[0]).toMatchObject({ label: 'app', target: { kind: 'path', path: 'C:\\Program Files\\App\\app.exe' } });
});

test('invalid url blocks saving', async ({ page }) => {
  await openDialog(page, { id: 'a', target: null });
  await page.getByTestId('tab-url').click();
  await page.getByTestId('url-input').fill('javascript:alert(1)');
  await expect(page.getByTestId('url-error')).toHaveText('このURLは登録できません');
  await expect(page.getByTestId('dialog-save')).toBeDisabled();
});

test('a url without a scheme is saved as https', async ({ page }) => {
  await openDialog(page, { id: 'a', label: '', target: null });
  await page.getByTestId('tab-url').click();
  await page.getByTestId('url-input').fill('www.example.com/docs');
  await expect(page.getByTestId('url-error')).toBeHidden();
  await page.getByTestId('dialog-save').click();
  expect((await lastSaved(page)).tiles[0]).toMatchObject({ label: 'www.example.com', target: { kind: 'url', url: 'https://www.example.com/docs' } });
});

test('switching to an empty tab keeps the current target', async ({ page }) => {
  await openDialog(page, { id: 'a', target: { kind: 'system', presetId: 'calc' } });
  await page.getByTestId('tab-url').click();
  await page.getByTestId('dialog-save').click();
  expect((await lastSaved(page)).tiles[0].target).toEqual({ kind: 'system', presetId: 'calc' });
});

test('hotkey capture, conflict detection and suspension', async ({ page }) => {
  await openDialog(page, { id: 'a' }, { extraTiles: [{ id: 'b', x: 20, hotkey: 'Control+Alt+B' }] });
  await page.getByTestId('hotkey-input').focus();
  await expect.poll(() => calls(page, 'suspendHotkeys')).toEqual([[true]]);
  await page.keyboard.press('Control+Alt+K');
  await expect(page.getByTestId('hotkey-input')).toHaveValue('Ctrl + Alt + K');
  await page.keyboard.press('Control+Alt+B');
  await expect(page.getByTestId('hotkey-error')).toHaveText('ほかで使用中のホットキーです');
  await expect(page.getByTestId('dialog-save')).toBeDisabled();
  await page.keyboard.press('Control+Alt+Space'); // パネル用と重複
  await expect(page.getByTestId('hotkey-error')).toHaveText('ほかで使用中のホットキーです');
  await page.keyboard.press('Control+Alt+J');
  await expect(page.getByTestId('hotkey-error')).toBeHidden();
  await page.getByTestId('label-input').focus();
  await expect.poll(() => calls(page, 'suspendHotkeys')).toEqual([[true], [false]]);
  await page.getByTestId('trigger-single').click();
  await page.getByTestId('dialog-save').click();
  expect((await lastSaved(page)).tiles.find((t) => t.id === 'a')).toMatchObject({ hotkey: 'Control+Alt+J', trigger: 'single' });
});

test('a hand-written hotkey in another case still counts as taken', async ({ page }) => {
  await openDialog(page, { id: 'a' }, { extraTiles: [{ id: 'b', x: 20, hotkey: 'ctrl+alt+b' }] });
  await page.getByTestId('hotkey-input').focus();
  await page.keyboard.press('Control+Alt+B');
  await expect(page.getByTestId('hotkey-error')).toHaveText('ほかで使用中のホットキーです');
});

test('hotkey can be cleared with Backspace or the clear button', async ({ page }) => {
  await openDialog(page, { id: 'a', hotkey: 'Control+Alt+K' });
  await expect(page.getByTestId('hotkey-input')).toHaveValue('Ctrl + Alt + K');
  await page.getByTestId('hotkey-input').focus();
  await page.keyboard.press('Backspace');
  await expect(page.getByTestId('hotkey-input')).toHaveValue('');
  await page.keyboard.press('Control+Alt+L');
  await page.getByTestId('hotkey-clear').click();
  await expect(page.getByTestId('hotkey-input')).toHaveValue('');
  await page.getByTestId('dialog-save').click();
  expect((await lastSaved(page)).tiles[0].hotkey).toBeNull();
});

test('Esc while recording a hotkey stops recording but keeps the dialog', async ({ page }) => {
  await openDialog(page, { id: 'a' });
  await page.getByTestId('hotkey-input').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tile-dialog')).toBeVisible();
  await expect.poll(() => calls(page, 'suspendHotkeys')).toEqual([[true], [false]]);
});

test('closing the dialog while recording resumes hotkeys', async ({ page }) => {
  await openDialog(page, { id: 'a' });
  await page.getByTestId('hotkey-input').focus();
  await page.evaluate(() => (document.querySelector('[data-testid="dialog-cancel"]') as HTMLButtonElement).click());
  await expect(page.getByTestId('tile-dialog')).toBeHidden();
  await expect.poll(() => calls(page, 'suspendHotkeys')).toEqual([[true], [false]]);
});

test('save reports a hotkey that could not be registered', async ({ page }) => {
  await openDialog(page, { id: 'a' }, { saveStatus: { panel: true, failedTileIds: ['a'] } });
  await page.getByTestId('hotkey-input').focus();
  await page.keyboard.press('Control+Alt+K');
  await page.getByTestId('dialog-save').click();
  await expect(page.getByTestId('toast')).toHaveText('ホットキー「Ctrl + Alt + K」を登録できませんでした（他のアプリが使用中の可能性があります）');
});

test('cancel and Esc discard changes', async ({ page }) => {
  await openDialog(page, { id: 'a' });
  await page.getByTestId('trigger-single').click();
  await page.getByTestId('dialog-cancel').click();
  await expect(page.getByTestId('tile-dialog')).toBeHidden();
  await page.locator('[data-tile-id="a"]').dblclick();
  await page.getByTestId('trigger-single').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tile-dialog')).toBeHidden();
  expect(await lastSavedOrNull(page)).toBeNull();
});

test('Esc that cancels a Japanese IME conversion does not close the dialog', async ({ page }) => {
  await openDialog(page, { id: 'a' });
  await page.getByTestId('trigger-single').click();
  await page.getByTestId('label-input').focus();
  await page.getByTestId('label-input').dispatchEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true });
  await expect(page.getByTestId('tile-dialog')).toBeVisible();
  await page.getByTestId('dialog-save').click();
  expect((await lastSaved(page)).tiles[0].trigger).toBe('single');
});

test('新規は「グリッドに追加」、既存は「グリッドを編集」、× で閉じる', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id: 'a', label: '電卓' }]) });
  await page.getByTestId('add-tile').click();
  await expect(page.getByTestId('dialog-title')).toHaveText('グリッドに追加');
  await page.getByTestId('dialog-close').click();
  await expect(page.getByTestId('tile-dialog')).toHaveCount(0);
  await expect(page.getByTestId('tile')).toHaveCount(1); // × でも作りかけは消える

  await page.getByTestId('edit-toggle').click();
  await page.locator('[data-tile-id="a"]').dblclick();
  await expect(page.getByTestId('dialog-title')).toHaveText('グリッドを編集');
  await page.getByTestId('dialog-close').click();
  await expect(page.getByTestId('tile-dialog')).toHaveCount(0);
  await expect(page.getByTestId('tile')).toHaveCount(1);
});

test('プリセット一覧とアプリ一覧に Windows のアイコン（取れなければ記号）を出す', async ({ page }) => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const apps = [
    { name: 'Editor', appId: 'Editor.App', exePath: 'C:\\Editor\\editor.exe' },
    { name: 'NoIcon', appId: 'NoIcon.App' },
  ];
  await openDialog(page, { id: 'a', target: null }, {
    apps,
    tileInfo: {
      [JSON.stringify({ kind: 'system', presetId: 'settings-home' })]: { icon: PNG, isDir: null, location: null },
      [JSON.stringify({ kind: 'app', appId: 'Editor.App', name: 'Editor', exePath: 'C:\\Editor\\editor.exe' })]: { icon: PNG, isDir: null, location: null },
    },
  });
  await page.getByTestId('tab-system').click();
  await expect(page.locator('[data-testid=preset-settings-home] [data-testid=item-icon] img')).toHaveAttribute('src', PNG);
  await expect(page.locator('[data-testid=preset-taskmgr] [data-testid=item-icon] .sym')).toHaveText('monitoring');
  await page.getByTestId('tab-app').click();
  await expect(page.locator('[data-app-id="Editor.App"] [data-testid=item-icon] img')).toHaveAttribute('src', PNG);
  await expect(page.locator('[data-app-id="NoIcon.App"] [data-testid=item-icon] .sym')).toHaveText('apps');
  await expect(page.locator('[data-app-id="NoIcon.App"]')).toContainText('NoIcon');
});

test('種類の切り替えは上の帯のタブと同じ見た目（選択中は黒地）', async ({ page }) => {
  await openDialog(page, { id: 'a', target: null });
  await page.getByTestId('tab-system').click();
  await expect(page.getByTestId('tab-system')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(page.getByTestId('tab-system')).toHaveCSS('color', 'rgb(226, 226, 226)');
  await expect(page.getByTestId('tab-url')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const bar = await page.locator('[data-testid=tile-dialog] .tabs').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bar).toBe('rgb(238, 238, 238)'); // 上の帯の種類タブと同じ #EEEEEE の地
});

test('ダイアログの後ろは黒 40% の幕、ダイアログは角 12px、入力欄は線が #C6C6C6 でフォーカスで黒', async ({ page }) => {
  await openDialog(page, { id: 'a', target: null });
  await expect(page.locator('.dialog-backdrop')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.4)');
  await expect(page.getByTestId('tile-dialog')).toHaveCSS('border-top-left-radius', '12px');
  const input = page.getByTestId('label-input');
  await expect(input).toHaveCSS('border-top-color', 'rgb(198, 198, 198)');
  await expect(input).toHaveCSS('border-top-left-radius', '4px');
  await input.focus();
  await expect(input).toHaveCSS('border-top-color', 'rgb(0, 0, 0)');
  await expect(page.getByTestId('dialog-save')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(page.getByTestId('dialog-cancel')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});

test('種類の切り替えの名前は上の帯のタブと同じ', async ({ page }) => {
  await openDialog(page, { id: 'a', target: null });
  await expect(page.getByTestId('tab-system')).toHaveText('Windows 機能');
  await expect(page.getByTestId('tab-path')).toHaveText('ファイル・フォルダー');
});

test('ダイアログを開いている間は、上の帯のドラッグ領域が効かない（Windows でタブが押せるように）', async ({ page }) => {
  await openDialog(page, { id: 'a', target: null });
  const region = (sel: string) =>
    page.locator(sel).evaluate((el) => getComputedStyle(el).getPropertyValue('-webkit-app-region') || (getComputedStyle(el) as unknown as { webkitAppRegion?: string }).webkitAppRegion || '');
  expect(await region('.header')).toBe('drag');
  expect(await region('.dialog-backdrop')).toBe('no-drag');
});

test.describe('表示のしかた', () => {
  const calc = { kind: 'system' as const, presetId: 'calc' };
  const NOTE = 'アプリの窓をこのグリッドの位置に置きます。アプリにはそれぞれ最小の大きさがあり、グリッドより大きい場合ははみ出します。';

  test('以前のグリッドは「クリックで起動」。呼び出し方とホットキーが見える', async ({ page }) => {
    await openDialog(page, { id: 'a', target: calc });
    await expect(page.getByTestId('display-launch')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('display-dock')).toHaveAttribute('aria-selected', 'false');
    await expect(page.getByTestId('trigger-double')).toBeVisible();
    await expect(page.getByTestId('hotkey-input')).toBeVisible();
    await expect(page.getByTestId('dock-note')).toHaveCount(0);
  });

  test('パネル上に表示: 呼び出し方は消え、説明と使う窓の一覧が出る。選んだ窓で保存する', async ({ page }) => {
    await openDialog(page, { id: 'a', target: calc, trigger: 'single' }, { dockWindows: [{ title: 'メモ1' }, { title: 'メモ2' }] });
    await page.getByTestId('display-dock').click();
    await expect(page.getByTestId('trigger-double')).toHaveCount(0);
    await expect(page.getByTestId('hotkey-input')).toBeVisible();
    await expect(page.getByTestId('dock-note')).toHaveText(NOTE);
    await expect(page.getByTestId('dock-window-new').locator('.item-name')).toHaveText('新しく開いた窓');
    await expect(page.getByTestId('dock-window-new')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('dock-window-item')).toHaveCount(2);
    expect(await calls(page, 'listDockWindows')).toEqual([[calc]]);
    await page.locator('[data-testid="dock-window-item"][data-title="メモ2"]').click();
    await expect(page.getByTestId('dock-window-new')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('dialog-save').click();
    expect((await lastSaved(page)).tiles[0]).toMatchObject({ display: 'dock', dock: { window: 'メモ2' }, trigger: 'single' });
  });

  test('新しく開いた窓のまま保存すると dock は空', async ({ page }) => {
    await openDialog(page, { id: 'a', target: calc });
    await page.getByTestId('display-dock').click();
    await page.getByTestId('dialog-save').click();
    const t = (await lastSaved(page)).tiles[0];
    expect(t.display).toBe('dock');
    expect(t.dock).toEqual({});
  });

  test('貼り付けられない登録先では選べず、理由が出る。URL にすると「クリックで起動」に戻る', async ({ page }) => {
    await openDialog(page, { id: 'a', target: { kind: 'system', presetId: 'taskmgr' } });
    await expect(page.getByTestId('display-dock')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByTestId('dock-reason')).toHaveText('管理者の権限で動くため、パネル上に表示できません');
    await page.getByTestId('tab-system').click();
    await page.getByTestId('preset-calc').click();
    await expect(page.getByTestId('dock-reason')).toHaveCount(0);
    await page.getByTestId('display-dock').click();
    await page.getByTestId('tab-url').click();
    await page.getByTestId('url-input').fill('https://example.com');
    await expect(page.getByTestId('display-launch')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('tab-system').click();
    await page.getByTestId('preset-calc').click();
    await expect(page.getByTestId('display-launch')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('dialog-save').click();
    expect((await lastSaved(page)).tiles[0].display).toBeUndefined();
  });

  test('クリックで起動に戻して保存すると、表示のしかたの情報は残らない', async ({ page }) => {
    await openDialog(page, { id: 'a', target: calc, display: 'dock', dock: { window: 'メモ1' } });
    await expect(page.getByTestId('display-dock')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('display-launch').click();
    await page.getByTestId('dialog-save').click();
    const t = (await lastSaved(page)).tiles[0];
    expect(t.display).toBeUndefined();
    expect(t.dock).toBeUndefined();
  });

  test('今は開いていない「使う窓」も、選んだまま見える。閉じた印は消さない', async ({ page }) => {
    await openDialog(page, { id: 'a', target: calc, display: 'dock', dock: { window: 'メモ9', closed: true } });
    await expect(page.locator('[data-testid="dock-window-item"][data-title="メモ9"]')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('dialog-save').click();
    expect((await lastSaved(page)).tiles[0].dock).toEqual({ window: 'メモ9', closed: true });
  });

  test('登録先を変えると、使う窓は「新しく開いた窓」に戻る', async ({ page }) => {
    await openDialog(page, { id: 'a', target: calc, display: 'dock', dock: { window: 'メモ9' } });
    await page.getByTestId('tab-system').click();
    await page.getByTestId('preset-notepad').click();
    await expect(page.getByTestId('dock-window-new')).toHaveAttribute('aria-pressed', 'true');
  });
});
