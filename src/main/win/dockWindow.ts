/**
 * アプリの窓を探して動かす（Windows のみ）。koffi で user32 / kernel32 / dwmapi を直接呼ぶ。
 * 失敗はすべて null / false / 何もしない に変え、例外を外に出さない。
 * この環境（Linux）では動作確認できないため、Windows の CI の結合テストと README の確認リストで確かめる。
 */
import { bringToFront, type FocusApi } from './focusWindow';

export type Hwnd = bigint;

/** 窓の情報。exe はフルパス、aumid はパッケージアプリのアプリ ID */
export interface WinInfo {
  hwnd: Hwnd;
  pid: number;
  exe: string | null;
  aumid: string | null;
  title: string;
  minimized: boolean;
  maximized: boolean;
}

/** 物理画素の矩形 */
export interface PxBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WinApi {
  /** 見えている（最小化を含む）トップレベルの窓。ツール窓・オーナー付き・クロークされた窓は除く */
  list(): WinInfo[];
  exists(h: Hwnd): boolean;
  /** GetWindowRect（見えない枠を含む） */
  rect(h: Hwnd): PxBox | null;
  /** 見える枠（DWMWA_EXTENDED_FRAME_BOUNDS）。取れなければ rect */
  frame(h: Hwnd): PxBox | null;
  /** 前面化せずに位置と大きさを変える。最大化中は先に元に戻す */
  place(h: Hwnd, r: PxBox): boolean;
  /** 前面化せずに、重なり順をいちばん上（常に手前の窓の下）にする */
  raise(h: Hwnd): void;
  isMinimized(h: Hwnd): boolean;
  /** 応答なし（IsHungAppWindow）。応答しない窓を動かすと、こちらも返事を待って固まる */
  isHung(h: Hwnd): boolean;
  /** 利用者がタイトルバーや枠をドラッグして、動かしている・大きさを変えている最中 */
  inMoveSize(h: Hwnd): boolean;
  /** 前面化しない最小化（SW_SHOWMINNOACTIVE） */
  minimize(h: Hwnd): void;
  /** 前面化せずに表示を戻す（SW_SHOWNOACTIVATE） */
  restore(h: Hwnd): void;
  setTopmost(h: Hwnd, on: boolean): void;
  activate(h: Hwnd): void;
  foreground(): Hwnd | null;
}

type Fn = (...args: unknown[]) => unknown;

const GW_OWNER = 4;
const GWL_EXSTYLE = -20;
const WS_EX_TOOLWINDOW = 0x80;
const DWMWA_EXTENDED_FRAME_BOUNDS = 9;
const DWMWA_CLOAKED = 14;
const SW_SHOWMINNOACTIVE = 7;
/** GetGUIThreadInfo: 窓を動かしている・大きさを変えている最中 */
const GUI_INMOVESIZE = 0x2;
const SW_SHOWNOACTIVATE = 4;
const SW_RESTORE = 9;
const HWND_TOP = 0;
const HWND_TOPMOST = -1;
const HWND_NOTOPMOST = -2;
const SWP_NOSIZE = 0x1;
const SWP_NOMOVE = 0x2;
const SWP_NOZORDER = 0x4;
const SWP_NOACTIVATE = 0x10;
const SWP_NOOWNERZORDER = 0x200;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const FRAME_CLASS = 'ApplicationFrameWindow';

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const box = (r: Rect): PxBox => ({ x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top });

let loaded: WinApi | null | undefined;

/** Windows 以外や、読み込みに失敗したときは null */
export function loadWinApi(): WinApi | null {
  if (loaded !== undefined) return loaded;
  loaded = null;
  if (process.platform !== 'win32') return loaded;
  try {
    loaded = create();
  } catch {
    loaded = null;
  }
  return loaded;
}

function create(): WinApi {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const dwmapi = koffi.load('dwmapi.dll');
  koffi.struct('DOCK_RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
  koffi.struct('DOCK_GUITHREADINFO', {
    cbSize: 'uint32_t',
    flags: 'uint32_t',
    hwndActive: 'intptr_t',
    hwndFocus: 'intptr_t',
    hwndCapture: 'intptr_t',
    hwndMenuOwner: 'intptr_t',
    hwndMoveSize: 'intptr_t',
    hwndCaret: 'intptr_t',
    rcCaret: 'DOCK_RECT',
  });
  const EnumProc = koffi.proto('int __stdcall DockEnumProc(intptr_t hwnd, intptr_t lParam)');
  const f = (lib: { func(sig: string): Fn }, sig: string): Fn => lib.func(sig);

  const EnumWindows = user32.func('__stdcall', 'EnumWindows', 'int', [koffi.pointer(EnumProc), 'intptr_t']) as Fn;
  const EnumChildWindows = user32.func('__stdcall', 'EnumChildWindows', 'int', ['intptr_t', koffi.pointer(EnumProc), 'intptr_t']) as Fn;
  const IsWindow = f(user32, 'int __stdcall IsWindow(intptr_t hwnd)');
  const IsWindowVisible = f(user32, 'int __stdcall IsWindowVisible(intptr_t hwnd)');
  const IsIconic = f(user32, 'int __stdcall IsIconic(intptr_t hwnd)');
  const IsZoomed = f(user32, 'int __stdcall IsZoomed(intptr_t hwnd)');
  const GetWindow = f(user32, 'intptr_t __stdcall GetWindow(intptr_t hwnd, uint32_t cmd)');
  const GetWindowLongPtrW = f(user32, 'intptr_t __stdcall GetWindowLongPtrW(intptr_t hwnd, int index)');
  const GetWindowTextW = f(user32, 'int __stdcall GetWindowTextW(intptr_t hwnd, uint16_t *buf, int max)');
  const GetClassNameW = f(user32, 'int __stdcall GetClassNameW(intptr_t hwnd, uint16_t *buf, int max)');
  const GetWindowThreadProcessId = f(user32, 'uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32_t *pid)');
  const IsHungAppWindow = f(user32, 'int __stdcall IsHungAppWindow(intptr_t hwnd)');
  const GetGUIThreadInfo = f(user32, 'int __stdcall GetGUIThreadInfo(uint32_t thread, _Inout_ DOCK_GUITHREADINFO *info)');
  const GetWindowRect = f(user32, 'int __stdcall GetWindowRect(intptr_t hwnd, _Out_ DOCK_RECT *rect)');
  const SetWindowPos = f(user32, 'int __stdcall SetWindowPos(intptr_t hwnd, intptr_t after, int x, int y, int cx, int cy, uint32_t flags)');
  const ShowWindow = f(user32, 'int __stdcall ShowWindow(intptr_t hwnd, int cmd)');
  const GetForegroundWindow = f(user32, 'intptr_t __stdcall GetForegroundWindow()');
  const SetForegroundWindow = f(user32, 'int __stdcall SetForegroundWindow(intptr_t hwnd)');
  const keybd_event = f(user32, 'void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)');
  const DwmRect = f(dwmapi, 'int32_t __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t attr, _Out_ DOCK_RECT *out, uint32_t size)');
  const DwmCloaked = f(dwmapi, 'int32_t __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t attr, _Out_ uint32_t *out, uint32_t size)');
  const OpenProcess = f(kernel32, 'intptr_t __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)');
  const CloseHandle = f(kernel32, 'int __stdcall CloseHandle(intptr_t h)');
  const QueryFullProcessImageNameW = f(kernel32, 'int __stdcall QueryFullProcessImageNameW(intptr_t h, uint32_t flags, uint16_t *buf, _Inout_ uint32_t *size)');
  const GetApplicationUserModelId = f(kernel32, 'int32_t __stdcall GetApplicationUserModelId(intptr_t h, _Inout_ uint32_t *len, uint16_t *buf)');

  const n = (h: Hwnd) => h; // koffi は intptr_t に bigint を受け付ける
  const big = (v: unknown): bigint => BigInt(v as number | bigint);
  /** UTF-16 の文字数 chars ぶんを文字列にする */
  const wide = (buf: Buffer, chars: number) => buf.toString('utf16le', 0, Math.max(0, chars) * 2);
  const charBuf = (chars: number) => Buffer.alloc(chars * 2);

  const text = (h: Hwnd, get: Fn) => {
    const buf = charBuf(512);
    return wide(buf, get(n(h), buf, 512) as number);
  };
  const pidOf = (h: Hwnd) => {
    const pid = [0];
    GetWindowThreadProcessId(n(h), pid);
    return pid[0];
  };
  const procInfo = (pid: number): { exe: string | null; aumid: string | null } => {
    const hp = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
    if (!hp || big(hp) === 0n) return { exe: null, aumid: null };
    try {
      const buf = charBuf(1024);
      const size = [1024];
      const exe = QueryFullProcessImageNameW(hp, 0, buf, size) ? wide(buf, size[0]) : null;
      const abuf = charBuf(256);
      const alen = [256];
      const aumid = GetApplicationUserModelId(hp, alen, abuf) === 0 ? wide(abuf, alen[0] - 1) : null;
      return { exe, aumid };
    } finally {
      CloseHandle(hp);
    }
  };
  /** ストアアプリの枠窓（ApplicationFrameHost）は、中のアプリの窓のプロセスで見分ける */
  const appPid = (h: Hwnd, framePid: number): number => {
    if (text(h, GetClassNameW) !== FRAME_CLASS) return framePid;
    let found = framePid;
    EnumChildWindows(n(h), (child: unknown) => {
      const p = pidOf(big(child));
      if (p !== framePid) {
        found = p;
        return 0;
      }
      return 1;
    }, 0);
    return found;
  };
  const cloaked = (h: Hwnd) => {
    const v = [0];
    return DwmCloaked(n(h), DWMWA_CLOAKED, v, 4) === 0 && v[0] !== 0;
  };
  const getRect = (h: Hwnd): PxBox | null => {
    const r = {} as Rect;
    return GetWindowRect(n(h), r) ? box(r) : null;
  };
  const safe = <T>(fn: () => T, fallback: T): T => {
    try {
      return fn();
    } catch {
      return fallback;
    }
  };
  const focus: FocusApi = {
    address: (h: unknown) => big(h),
    GetForegroundWindow,
    IsIconic,
    ShowWindow,
    keybd_event,
    SetForegroundWindow,
  };

  return {
    list: () =>
      safe(() => {
        const out: WinInfo[] = [];
        EnumWindows((raw: unknown) => {
          const h = big(raw);
          try {
            if (!IsWindowVisible(n(h))) return 1;
            if (big(GetWindow(n(h), GW_OWNER)) !== 0n) return 1;
            if (big(GetWindowLongPtrW(n(h), GWL_EXSTYLE)) & BigInt(WS_EX_TOOLWINDOW)) return 1;
            if (cloaked(h)) return 1;
            const framePid = pidOf(h);
            const pid = appPid(h, framePid);
            out.push({ hwnd: h, pid, ...procInfo(pid), title: text(h, GetWindowTextW), minimized: !!IsIconic(n(h)), maximized: !!IsZoomed(n(h)) });
          } catch {
            // この窓は飛ばす
          }
          return 1;
        }, 0);
        return out;
      }, []),
    exists: (h) => safe(() => !!IsWindow(n(h)), false),
    rect: (h) => safe(() => getRect(h), null),
    frame: (h) =>
      safe(() => {
        const r = {} as Rect;
        return DwmRect(n(h), DWMWA_EXTENDED_FRAME_BOUNDS, r, 16) === 0 ? box(r) : getRect(h);
      }, null),
    place: (h, r) =>
      safe(() => {
        // 最大化は元に戻す（最小化からの復帰は前面化するので、呼び出し側が restore で行う）
        if (IsZoomed(n(h))) ShowWindow(n(h), SW_RESTORE);
        return !!SetWindowPos(n(h), HWND_TOP, r.x, r.y, r.width, r.height, SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
      }, false),
    raise: (h) => safe(() => void SetWindowPos(n(h), HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER), undefined),
    isMinimized: (h) => safe(() => !!IsIconic(n(h)), false),
    // 確かめられないときは、ふだんどおり扱う（貼り付けが止まらないように）
    isHung: (h) => safe(() => !!IsHungAppWindow(n(h)), false),
    inMoveSize: (h) =>
      safe(() => {
        const thread = GetWindowThreadProcessId(n(h), [0]) as number;
        if (!thread) return false;
        const info = { cbSize: koffi.sizeof('DOCK_GUITHREADINFO') } as Record<string, unknown>;
        if (!GetGUIThreadInfo(thread, info)) return false;
        return ((info.flags as number) & GUI_INMOVESIZE) !== 0 && big(info.hwndMoveSize) === h;
      }, false),
    minimize: (h) => safe(() => void ShowWindow(n(h), SW_SHOWMINNOACTIVE), undefined),
    restore: (h) => safe(() => void ShowWindow(n(h), SW_SHOWNOACTIVATE), undefined),
    setTopmost: (h, on) =>
      safe(() => void SetWindowPos(n(h), on ? HWND_TOPMOST : HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE), undefined),
    activate: (h) => safe(() => bringToFront(focus, n(h)), undefined),
    foreground: () =>
      safe(() => {
        const h = big(GetForegroundWindow());
        return h === 0n ? null : h;
      }, null),
  };
}
