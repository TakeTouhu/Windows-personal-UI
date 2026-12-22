/**
 * Windows のシェル（エクスプローラーと同じ仕組み）からアイコンの画素を取る（Windows のみ）。
 * IShellItemImageFactory::GetImage を koffi で呼ぶ。ストアアプリ（shell:AppsFolder\…）、ショートカット、
 * フォルダー、shell:Downloads などの名前もエクスプローラーと同じアイコンになる。
 * 失敗はすべて null で返し、例外は投げない。
 */

type Fn = (...args: unknown[]) => unknown;

export interface IconBitmap {
  width: number;
  height: number;
  /** 上の行から並んだ BGRA（アルファ乗算済み）。Electron の nativeImage.createFromBitmap にそのまま渡せる */
  bgra: Buffer;
}

interface Shell {
  koffi: {
    decode: (ptr: unknown, type: unknown, len?: number) => unknown;
    call: (ptr: unknown, type: unknown, ...args: unknown[]) => unknown;
  };
  SHCreateItemFromParsingName: Fn;
  GetObjectW: Fn;
  GetDC: Fn;
  ReleaseDC: Fn;
  GetDIBits: Fn;
  DeleteObject: Fn;
  GetImage: unknown;
  Release: unknown;
  iid: Buffer;
}

/** IShellItemImageFactory = {BCC18B79-BA16-442F-80C4-8A59C30C463B} */
function iidBytes(): Buffer {
  const b = Buffer.alloc(16);
  b.writeUInt32LE(0xbcc18b79, 0);
  b.writeUInt16LE(0xba16, 4);
  b.writeUInt16LE(0x442f, 6);
  Buffer.from([0x80, 0xc4, 0x8a, 0x59, 0xc3, 0x0c, 0x46, 0x3b]).copy(b, 8);
  return b;
}

const SIIGBF_BIGGERSIZEOK = 0x1;
const SIIGBF_ICONONLY = 0x4;
const COINIT_APARTMENTTHREADED = 0x2;
const BI_RGB = 0;
const DIB_RGB_COLORS = 0;
/** BITMAP 構造体（64 ビット）: bmType, bmWidth, bmHeight, bmWidthBytes (各 4)、bmPlanes, bmBitsPixel (各 2)、余白 4、bmBits (8) */
const BITMAP_SIZE = 32;

let shell: Shell | null | undefined;

function load(): Shell | null {
  if (shell !== undefined) return shell;
  shell = null;
  if (process.platform !== 'win32') return shell;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi');
    const shell32 = koffi.load('shell32.dll');
    const gdi32 = koffi.load('gdi32.dll');
    const user32 = koffi.load('user32.dll');
    const ole32 = koffi.load('ole32.dll');
    koffi.struct('MP_SIZE', { cx: 'long', cy: 'long' });
    const CoInitializeEx = ole32.func('long __stdcall CoInitializeEx(void *reserved, uint32_t coinit)');
    // Electron の UI スレッドでは初期化済み（S_FALSE などが返るだけ）。テストなど素の Node では、ここで初期化する
    CoInitializeEx(null, COINIT_APARTMENTTHREADED);
    shell = {
      koffi,
      SHCreateItemFromParsingName: shell32.func(
        'long __stdcall SHCreateItemFromParsingName(const char16_t *path, void *pbc, void *riid, _Out_ void **ppv)',
      ),
      GetObjectW: gdi32.func('int __stdcall GetObjectW(void *h, int c, void *pv)'),
      GetDC: user32.func('void * __stdcall GetDC(void *hwnd)'),
      ReleaseDC: user32.func('int __stdcall ReleaseDC(void *hwnd, void *hdc)'),
      GetDIBits: gdi32.func('int __stdcall GetDIBits(void *hdc, void *hbm, uint32_t start, uint32_t lines, void *bits, void *bmi, uint32_t usage)'),
      DeleteObject: gdi32.func('int __stdcall DeleteObject(void *h)'),
      GetImage: koffi.proto('long __stdcall MP_GetImage(void *self, MP_SIZE size, int flags, _Out_ void **phbm)'),
      Release: koffi.proto('uint32_t __stdcall MP_Release(void *self)'),
      iid: iidBytes(),
    };
  } catch {
    shell = null;
  }
  return shell;
}

/** HBITMAP から上の行から並んだ BGRA を読む */
function readBitmap(s: Shell, hbm: unknown): IconBitmap | null {
  const info = Buffer.alloc(BITMAP_SIZE);
  if (!s.GetObjectW(hbm, BITMAP_SIZE, info)) return null;
  const width = info.readInt32LE(4);
  const height = Math.abs(info.readInt32LE(8));
  if (width <= 0 || height <= 0 || width > 1024 || height > 1024) return null;

  const bmi = Buffer.alloc(44); // BITMAPINFOHEADER (40) + RGBQUAD 1 つ
  bmi.writeUInt32LE(40, 0);
  bmi.writeInt32LE(width, 4);
  bmi.writeInt32LE(-height, 8); // 負の高さ = 上の行から
  bmi.writeUInt16LE(1, 12);
  bmi.writeUInt16LE(32, 14);
  bmi.writeUInt32LE(BI_RGB, 16);
  const bgra = Buffer.alloc(width * height * 4);
  const dc = s.GetDC(null);
  try {
    if (s.GetDIBits(dc, hbm, 0, height, bgra, bmi, DIB_RGB_COLORS) !== height) return null;
  } finally {
    s.ReleaseDC(null, dc);
  }
  // 古い形式のアイコンはアルファが全部 0 のことがある。その場合は不透明として扱う
  let anyAlpha = false;
  for (let i = 3; i < bgra.length; i += 4) if (bgra[i] !== 0) {
    anyAlpha = true;
    break;
  }
  if (!anyAlpha) for (let i = 3; i < bgra.length; i += 4) bgra[i] = 255;
  return { width, height, bgra };
}

export function shellIconBitmap(parsingName: string, sizePx: number): IconBitmap | null {
  const s = load();
  if (!s) return null;
  let factory: unknown = null;
  let hbm: unknown = null;
  try {
    const out: unknown[] = [null];
    if (s.SHCreateItemFromParsingName(parsingName, null, s.iid, out) !== 0 || !out[0]) return null;
    factory = out[0];
    // COM のオブジェクトの先頭は関数表（vtable）へのポインタ。GetImage は 4 番目、Release は 3 番目
    const vtbl = s.koffi.decode(factory, 'void *');
    const fns = s.koffi.decode(vtbl, 'void *', 4) as unknown[];
    const hb: unknown[] = [null];
    const hr = s.koffi.call(fns[3], s.GetImage, factory, { cx: sizePx, cy: sizePx }, SIIGBF_BIGGERSIZEOK | SIIGBF_ICONONLY, hb);
    if (hr !== 0 || !hb[0]) return null;
    hbm = hb[0];
    return readBitmap(s, hbm);
  } catch {
    return null;
  } finally {
    try {
      if (hbm) s.DeleteObject(hbm);
      if (factory) {
        const vtbl = s.koffi.decode(factory, 'void *');
        const fns = s.koffi.decode(vtbl, 'void *', 3) as unknown[];
        s.koffi.call(fns[2], s.Release, factory);
      }
    } catch {
      // 後片付けの失敗は無視する
    }
  }
}
