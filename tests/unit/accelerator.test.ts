import { expect, test } from 'vitest';
import { acceleratorFromKeyEvent, formatAccelerator, normalizeAccelerator, sameAccelerator, type KeyLike } from '../../src/shared/accelerator';

function k(code: string, m: { ctrl?: 1; alt?: 1; shift?: 1; meta?: 1 }): KeyLike {
  return { code, ctrlKey: !!m.ctrl, altKey: !!m.alt, shiftKey: !!m.shift, metaKey: !!m.meta };
}

test('acceleratorFromKeyEvent', () => {
  expect(acceleratorFromKeyEvent(k('KeyK', { ctrl: 1, alt: 1 }))).toBe('Control+Alt+K');
  expect(acceleratorFromKeyEvent(k('Space', { ctrl: 1, alt: 1 }))).toBe('Control+Alt+Space');
  expect(acceleratorFromKeyEvent(k('Digit1', { alt: 1 }))).toBe('Alt+1');
  expect(acceleratorFromKeyEvent(k('KeyQ', { meta: 1, shift: 1 }))).toBe('Shift+Super+Q');
  expect(acceleratorFromKeyEvent(k('F5', {}))).toBe('F5');
  expect(acceleratorFromKeyEvent(k('KeyA', {}))).toBeNull();
  expect(acceleratorFromKeyEvent(k('KeyA', { shift: 1 }))).toBeNull();
  expect(acceleratorFromKeyEvent(k('ShiftLeft', { shift: 1 }))).toBeNull();
  expect(acceleratorFromKeyEvent(k('Escape', { ctrl: 1 }))).toBeNull();
});

test('formatAccelerator', () => {
  expect(formatAccelerator('Control+Alt+Space')).toBe('Ctrl + Alt + Space');
  expect(formatAccelerator('Shift+Super+Q')).toBe('Shift + Win + Q');
});

test('sameAccelerator ignores case, aliases and modifier order', () => {
  expect(sameAccelerator('Control+Alt+B', 'ctrl+alt+b')).toBe(true);
  expect(sameAccelerator('Control+Alt+B', 'Alt+CommandOrControl+B')).toBe(true);
  expect(sameAccelerator('Control+Shift+Super+X', 'Super+Shift+Ctrl+x')).toBe(true);
  expect(sameAccelerator('Control+Alt+Space', 'Control+Alt+space')).toBe(true);
  expect(sameAccelerator('Control+Alt+B', 'Control+Shift+B')).toBe(false);
  expect(sameAccelerator('Control+Alt+B', 'Control+Alt+C')).toBe(false);
});

test('normalizeAccelerator accepts only what the recorder could produce, in its form', () => {
  expect(normalizeAccelerator('ctrl+alt+k')).toBe('Control+Alt+K');
  expect(normalizeAccelerator('Alt+CommandOrControl+space')).toBe('Control+Alt+Space');
  expect(normalizeAccelerator('Super+Shift+1')).toBe('Shift+Super+1');
  expect(normalizeAccelerator('f5')).toBe('F5');
  expect(normalizeAccelerator('Control+Alt+Up')).toBe('Control+Alt+Up');
  expect(normalizeAccelerator('Control+/')).toBe('Control+/');
  expect(normalizeAccelerator('A')).toBeNull();
  expect(normalizeAccelerator('Shift+B')).toBeNull();
  expect(normalizeAccelerator('Control+Alt+NoSuchKey')).toBeNull();
  expect(normalizeAccelerator('Control+Alt')).toBeNull();
  expect(normalizeAccelerator('Control+Foo+K')).toBeNull();
  expect(normalizeAccelerator('')).toBeNull();
});
