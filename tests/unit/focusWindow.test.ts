import { expect, test } from 'vitest';
import { bringToFront, type FocusApi } from '../../src/main/win/focusWindow';

function fake(opts: { foreground: number; iconic?: boolean }) {
  const calls: string[] = [];
  const w: FocusApi = {
    address: (h) => BigInt(h as number),
    GetForegroundWindow: () => opts.foreground,
    IsIconic: () => (opts.iconic ? 1 : 0),
    ShowWindow: () => {
      calls.push('restore');
      return 1;
    },
    keybd_event: () => {
      calls.push('alt');
    },
    SetForegroundWindow: () => {
      calls.push('foreground');
      return 1;
    },
  };
  return { w, calls };
}

test('a window that is already in front is left alone (no Alt press that would open its menu bar)', () => {
  const { w, calls } = fake({ foreground: 7 });
  bringToFront(w, 7);
  expect(calls).toEqual([]);
});

test('another window is brought to the front with the Alt workaround', () => {
  const { w, calls } = fake({ foreground: 3 });
  bringToFront(w, 7);
  expect(calls).toEqual(['alt', 'alt', 'foreground']);
});

test('a minimised window is restored first', () => {
  const { w, calls } = fake({ foreground: 3, iconic: true });
  bringToFront(w, 7);
  expect(calls).toEqual(['restore', 'alt', 'alt', 'foreground']);
});
