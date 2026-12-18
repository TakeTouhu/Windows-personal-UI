/**
 * 起動済みアプリのウィンドウを手前に出す（Windows のみ・ベストエフォート）。
 * koffi で user32 / kernel32 を直接呼ぶ。失敗したら false を返し、呼び出し側は通常どおり起動する。
 * この環境（Linux）では動作確認できないため、README の確認リストで Windows 上の確認をお願いしている。
 */

type Fn = (...args: unknown[]) => unknown;

interface Win32 {
  /** ポインタ（HWND）のアドレス。同じウィンドウかどうかの比較に使う */
  address: (h: unknown) => bigint;
  GetForegroundWindow: Fn;
  EnumWindows: Fn;
  GetWindowThreadProcessId: Fn;
  IsWindowVisible: Fn;
  GetWindow: Fn;
  IsIconic: Fn;
  ShowWindow: Fn;
  SetForegroundWindow: Fn;
  keybd_event: Fn;
  OpenProcess: Fn;
  CloseHandle: Fn;
  QueryFullProcessImageNameW: Fn;
}

const GW_OWNER = 4;
const SW_RESTORE = 9;
const VK_MENU = 0x12;
const KEYEVENTF_KEYUP = 2;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

let api: Win32 | null | undefined;

function load(): Win32 | null {
  if (api !== undefined) return api;
  api = null;
  if (process.platform !== 'win32') return api;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    koffi.pointer('HWND', koffi.opaque());
    koffi.pointer('HANDLE', koffi.opaque());
    const EnumWindowsProc = koffi.proto('int __stdcall EnumWindowsProc(HWND hwnd, intptr_t lParam)');
    api = {
      address: (h: unknown) => koffi.address(h),
      GetForegroundWindow: user32.func('HWND __stdcall GetForegroundWindow()'),
      EnumWindows: user32.func('__stdcall', 'EnumWindows', 'int', [koffi.pointer(EnumWindowsProc), 'intptr_t']),
      GetWindowThreadProcessId: user32.func('uint32_t __stdcall GetWindowThreadProcessId(HWND hwnd, _Out_ uint32_t *pid)'),
      IsWindowVisible: user32.func('int __stdcall IsWindowVisible(HWND hwnd)'),
      GetWindow: user32.func('HWND __stdcall GetWindow(HWND hwnd, uint32_t cmd)'),
      IsIconic: user32.func('int __stdcall IsIconic(HWND hwnd)'),
      ShowWindow: user32.func('int __stdcall ShowWindow(HWND hwnd, int cmd)'),
      SetForegroundWindow: user32.func('int __stdcall SetForegroundWindow(HWND hwnd)'),
      keybd_event: user32.func('void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)'),
      OpenProcess: kernel32.func('HANDLE __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)'),
      CloseHandle: kernel32.func('int __stdcall CloseHandle(HANDLE h)'),
      QueryFullProcessImageNameW: kernel32.func(
        'int __stdcall QueryFullProcessImageNameW(HANDLE h, uint32_t flags, uint16_t *buf, _Inout_ uint32_t *size)',
      ),
    };
  } catch {
    api = null;
  }
  return api;
}

/** 前面化に使う関数（テストで差し替えられるよう分けている） */
export type FocusApi = Pick<Win32, 'address' | 'GetForegroundWindow' | 'IsIconic' | 'ShowWindow' | 'keybd_event' | 'SetForegroundWindow'>;

/** ウィンドウを手前に出す。すでに手前にあるときは何もしない（Alt の送信でメニューバーが開くのを避ける）。 */
export function bringToFront(w: FocusApi, hwnd: unknown): void {
  if (w.IsIconic(hwnd)) w.ShowWindow(hwnd, SW_RESTORE);
  const fg = w.GetForegroundWindow();
  if (fg && w.address(fg) === w.address(hwnd)) return;
  // 別プロセスへの前面化制限を避けるため、Alt キーの押下・解放を送ってから前面化する
  w.keybd_event(VK_MENU, 0, 0, 0);
  w.keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0);
  w.SetForegroundWindow(hwnd);
}

function imagePath(w: Win32, pid: number, cache: Map<number, string | null>): string | null {
  if (cache.has(pid)) return cache.get(pid) ?? null;
  let result: string | null = null;
  const h = w.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
  if (h) {
    const chars = 1024;
    const buf = Buffer.alloc(chars * 2);
    const size = [chars];
    if (w.QueryFullProcessImageNameW(h, 0, buf, size)) result = buf.toString('utf16le', 0, size[0] * 2);
    w.CloseHandle(h);
  }
  cache.set(pid, result);
  return result;
}

export function focusExistingWindow(exePath: string): boolean {
  const w = load();
  if (!w) return false;
  try {
    const wanted = exePath.toLowerCase();
    const cache = new Map<number, string | null>();
    let found: unknown = null;
    w.EnumWindows((hwnd: unknown) => {
      if (!w.IsWindowVisible(hwnd) || w.GetWindow(hwnd, GW_OWNER)) return 1;
      const pid = [0];
      w.GetWindowThreadProcessId(hwnd, pid);
      const img = imagePath(w, pid[0], cache);
      if (img && img.toLowerCase() === wanted) {
        found = hwnd;
        return 0;
      }
      return 1;
    }, 0);
    if (!found) return false;
    bringToFront(w, found);
    return true;
  } catch {
    return false;
  }
}
