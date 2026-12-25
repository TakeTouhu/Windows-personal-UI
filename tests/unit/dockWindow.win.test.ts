import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, describe, expect, test } from 'vitest';
import { loadWinApi, type Hwnd } from '../../src/main/win/dockWindow';

/** Windows の CI でだけ走る結合テスト: メモ帳の窓を実際に探して、動かして、最小化する */
describe.skipIf(process.platform !== 'win32')('Windows の窓の操作（メモ帳）', () => {
  let child: ChildProcess | null = null;
  afterAll(() => {
    child?.kill();
  });

  test('メモ帳の窓を見つけ、置き、最小化して戻せる', async (ctx) => {
    const api = loadWinApi();
    expect(api).not.toBeNull();
    if (!api) return;
    const before = new Set(api.list().map((w) => w.hwnd));
    child = spawn('notepad.exe', [], { detached: false, stdio: 'ignore' });
    let hwnd: Hwnd | null = null;
    for (let i = 0; i < 40 && hwnd === null; i++) {
      await new Promise((r) => setTimeout(r, 250));
      hwnd = api.list().find((w) => !before.has(w.hwnd) && (w.exe ?? '').toLowerCase().endsWith('notepad.exe'))?.hwnd ?? null;
    }
    if (hwnd === null) {
      ctx.skip('メモ帳の窓が見つかりません（デスクトップのない環境の可能性）');
      return;
    }
    expect(api.exists(hwnd)).toBe(true);
    // 応答しているメモ帳で、誰もドラッグしていない
    expect(api.isHung(hwnd)).toBe(false);
    expect(api.inMoveSize(hwnd)).toBe(false);
    const rect = api.rect(hwnd)!;
    const frame = api.frame(hwnd)!;
    expect(rect.width).toBeGreaterThan(0);
    expect(frame.width).toBeLessThanOrEqual(rect.width);

    expect(api.place(hwnd, { x: 100, y: 100, width: 600, height: 400 })).toBe(true);
    const placed = api.rect(hwnd)!;
    expect(Math.abs(placed.x - 100)).toBeLessThanOrEqual(10);
    expect(Math.abs(placed.width - 600)).toBeLessThanOrEqual(10);

    // 1×1 に置いても、アプリの最小の大きさまでしか縮まない（貼り付けるときに最小の大きさを測る方法）
    expect(api.place(hwnd, { x: 100, y: 100, width: 1, height: 1 })).toBe(true);
    const smallest = api.frame(hwnd)!;
    expect(smallest.width).toBeGreaterThan(1);
    expect(smallest.height).toBeGreaterThan(1);

    api.minimize(hwnd);
    expect(api.list().find((w) => w.hwnd === hwnd)?.minimized).toBe(true);
    api.restore(hwnd);
    expect(api.list().find((w) => w.hwnd === hwnd)?.minimized).toBe(false);
    api.raise(hwnd);
    api.setTopmost(hwnd, true);
    api.setTopmost(hwnd, false);
  }, 20_000);
});
