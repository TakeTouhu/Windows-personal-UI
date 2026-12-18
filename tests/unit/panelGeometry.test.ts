import { expect, test } from 'vitest';
import { panelBounds } from '../../src/main/panelGeometry';

const laptop = { x: 0, y: 0, width: 1366, height: 728 };

test('panel is centred in the work area', () => {
  expect(panelBounds(600, laptop)).toEqual({ x: 383, y: 64, width: 600, height: 600 });
});

test('panel never grows past the work area', () => {
  expect(panelBounds(1000, laptop)).toEqual({ x: 319, y: 0, width: 728, height: 728 });
});

test('resizing keeps the given centre but stays inside the work area', () => {
  expect(panelBounds(400, laptop, { x: 300, y: 300 })).toEqual({ x: 100, y: 100, width: 400, height: 400 });
  expect(panelBounds(800, laptop, { x: 1200, y: 300 })).toEqual({ x: 638, y: 0, width: 728, height: 728 });
});

test('a second monitor keeps its offset', () => {
  expect(panelBounds(600, { x: 1920, y: 0, width: 1920, height: 1040 })).toEqual({ x: 2580, y: 220, width: 600, height: 600 });
});
