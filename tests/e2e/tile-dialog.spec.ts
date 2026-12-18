import { expect, test } from '@playwright/test';
import { calls, lastSaved, lastSavedOrNull, openDialog } from './fixtures';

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
  await page.getByTestId('color-teal').click();
  await page.getByTestId('trigger-single').click();
  await page.getByTestId('dialog-save').click();
  expect((await lastSaved(page)).tiles.find((t) => t.id === 'a')).toMatchObject({ hotkey: 'Control+Alt+J', color: 'teal', trigger: 'single' });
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
  await openDialog(page, { id: 'a', color: 'slate' });
  await page.getByTestId('color-teal').click();
  await page.getByTestId('dialog-cancel').click();
  await expect(page.getByTestId('tile-dialog')).toBeHidden();
  await page.locator('[data-tile-id="a"]').dblclick();
  await page.getByTestId('color-red').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tile-dialog')).toBeHidden();
  expect(await lastSavedOrNull(page)).toBeNull();
});

test('Esc that cancels a Japanese IME conversion does not close the dialog', async ({ page }) => {
  await openDialog(page, { id: 'a' });
  await page.getByTestId('color-teal').click();
  await page.getByTestId('label-input').focus();
  await page.getByTestId('label-input').dispatchEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true });
  await expect(page.getByTestId('tile-dialog')).toBeVisible();
  await page.getByTestId('dialog-save').click();
  expect((await lastSaved(page)).tiles[0].color).toBe('teal');
});
