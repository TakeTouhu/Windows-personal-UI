/**
 * Explorer でダブルクリックしたときと同じ方法（ShellExecuteW）で起動する。Windows のみ。
 * 管理者権限が必要なアプリの確認画面、コンソールアプリのウィンドウ、.bat や .lnk への引数を
 * Windows に任せられる。引数は入力された文字列をそのまま渡す。
 */

const SW_SHOWNORMAL = 1;

const MESSAGES: Record<number, string> = {
  0: 'メモリまたはリソースが足りません',
  2: 'ファイルが見つかりません',
  3: '場所が見つかりません',
  5: 'アクセスが拒否されました（管理者の許可が得られなかった可能性があります）',
  8: 'メモリが足りません',
  11: '実行できない形式のファイルです',
  26: 'ファイルがほかのプログラムで使用中です',
  27: 'このファイルを開くアプリが設定されていません',
  28: 'アプリとの通信に失敗しました',
  29: 'アプリとの通信に失敗しました',
  30: 'アプリとの通信に失敗しました',
  31: 'このファイルを開くアプリが設定されていません',
  32: '必要な DLL が見つかりません',
};

/** ShellExecuteW の戻り値（32 以下は失敗）を画面に出す文に */
export function shellExecuteError(code: number): string {
  return MESSAGES[code] ?? `起動に失敗しました（コード ${code}）`;
}

type ShellExecuteW = (hwnd: null, op: string | null, file: string, params: string | null, dir: string | null, show: number) => unknown;

let fn: ShellExecuteW | null | undefined;

function load(): ShellExecuteW | null {
  if (fn !== undefined) return fn;
  fn = null;
  if (process.platform !== 'win32') return fn;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi');
    const shell32 = koffi.load('shell32.dll');
    fn = shell32.func('intptr_t __stdcall ShellExecuteW(void *hwnd, str16 op, str16 file, str16 params, str16 dir, int show)') as ShellExecuteW;
  } catch {
    fn = null;
  }
  return fn ?? null;
}

/** 失敗したら、理由を日本語にした Error で reject する */
export async function shellExecute(file: string, params: string, cwd?: string): Promise<void> {
  const f = load();
  if (!f) throw new Error('この環境では起動できません');
  // 操作は既定の動作（ダブルクリックと同じ）。COM の初期化済みなメインスレッドで同期的に呼ぶ
  const code = Number(f(null, null, file, params || null, cwd ?? null, SW_SHOWNORMAL));
  if (code <= 32) throw new Error(shellExecuteError(code));
}
