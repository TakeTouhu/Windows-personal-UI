import { expect, test } from 'vitest';
import { parseDockRecords } from '../../src/main/dockRecords';

test('parseDockRecords: 正しい記録だけ残し、壊れたものは捨てる', () => {
  const good = { tileId: 'c', hwnd: '123', pid: 4, original: { x: 1, y: 2, width: 3, height: 4 } };
  const fresh = { tileId: 'd', hwnd: '5', pid: 6, original: null };
  expect(parseDockRecords([good, fresh, { tileId: 'x' }, 42, { ...good, hwnd: 'abc' }, { ...good, original: { x: 1 } }])).toEqual([good, fresh]);
  expect(parseDockRecords('broken')).toEqual([]);
  expect(parseDockRecords(null)).toEqual([]);
});
