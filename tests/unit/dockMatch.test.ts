import { expect, test } from 'vitest';
import { matchesIdentity, pickWindow, windowChoices } from '../../src/main/dockMatch';
import type { WinInfo } from '../../src/main/win/dockWindow';

const CALC = 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App';
const calcId = { aumids: [CALC], exes: ['calculatorapp.exe', 'calc.exe'] };
const notesId = { aumids: [], exes: ['notes.exe'] };

const w = (hwnd: number, over: Partial<WinInfo>): WinInfo => ({
  hwnd: BigInt(hwnd),
  pid: hwnd,
  exe: null,
  aumid: null,
  title: `窓${hwnd}`,
  minimized: false,
  maximized: false,
  ...over,
});

test('matchesIdentity: アプリ ID は大文字小文字を無視、exe はファイル名で比べる', () => {
  expect(matchesIdentity(w(1, { aumid: CALC.toLowerCase() }), calcId)).toBe(true);
  expect(matchesIdentity(w(2, { exe: 'C:\\Program Files\\WindowsApps\\Microsoft.WindowsCalculator_11\\CalculatorApp.exe' }), calcId)).toBe(true);
  expect(matchesIdentity(w(3, { exe: 'C:\\Windows\\notepad.exe', aumid: 'Other!App' }), calcId)).toBe(false);
  expect(matchesIdentity(w(4, {}), calcId)).toBe(false);
});

test('windowChoices: 一致する窓だけ、タイトルが空の窓は除く', () => {
  const all = [w(1, { exe: 'D:\\notes.exe', title: 'メモ1' }), w(2, { exe: 'D:\\notes.exe', title: '' }), w(3, { exe: 'D:\\other.exe', title: '別' })];
  expect(windowChoices(all, notesId).map((x) => x.title)).toEqual(['メモ1']);
});

test('pickWindow: 前回の窓 → 選んだタイトル → 最初の一致。ほかのグリッドが使っている窓は選ばない', () => {
  const a = w(1, { exe: 'D:\\notes.exe', title: 'メモ1' });
  const b = w(2, { exe: 'D:\\notes.exe', title: 'メモ2' });
  const all = [a, b];
  expect(pickWindow(all, notesId, undefined, new Set(), 2n)).toBe(b);
  expect(pickWindow(all, notesId, { window: 'メモ2' }, new Set(), null)).toBe(b);
  expect(pickWindow(all, notesId, undefined, new Set(), null)).toBe(a);
  expect(pickWindow(all, notesId, undefined, new Set([1n]), null)).toBe(b);
  expect(pickWindow(all, notesId, { window: 'メモ2' }, new Set([2n]), null)).toBeNull();
  expect(pickWindow(all, notesId, { window: 'メモ3' }, new Set(), null)).toBeNull();
  // 前回の窓でも、選んだタイトルと違えば使わない
  expect(pickWindow(all, notesId, { window: 'メモ1' }, new Set(), 2n)).toBe(a);
});
