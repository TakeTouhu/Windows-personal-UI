import type { DockIdentity } from '../shared/dockable';
import type { DockPrefs } from '../shared/types';
import type { Hwnd, WinInfo } from './win/dockWindow';

const fileName = (p: string) => (p.split(/[\\/]/).pop() ?? p).toLowerCase();

/** 窓が登録先のアプリのものか。アプリ ID（大文字小文字を無視）か exe のファイル名で見分ける */
export function matchesIdentity(w: WinInfo, id: DockIdentity): boolean {
  if (w.aumid && id.aumids.some((a) => a.toLowerCase() === w.aumid!.toLowerCase())) return true;
  return !!w.exe && id.exes.includes(fileName(w.exe));
}

/** 登録ダイアログの「使う窓」に出す、そのアプリの窓（タイトルのあるもの） */
export function windowChoices(all: WinInfo[], id: DockIdentity): WinInfo[] {
  return all.filter((w) => w.title !== '' && matchesIdentity(w, id));
}

/**
 * 貼り付ける窓を選ぶ。①前回貼っていた窓 ②「使う窓」で選んだタイトルの窓 ③最初に見つかった窓。
 * ほかのグリッドが使っている窓（taken）は選ばない。タイトルを選んでいるのに見つからなければ null。
 */
export function pickWindow(all: WinInfo[], id: DockIdentity, prefs: DockPrefs | undefined, taken: Set<Hwnd>, remembered: Hwnd | null): WinInfo | null {
  const free = all.filter((w) => !taken.has(w.hwnd) && matchesIdentity(w, id));
  const wanted = prefs?.window;
  const ok = (w: WinInfo) => wanted === undefined || w.title === wanted;
  const prev = remembered === null ? undefined : free.find((w) => w.hwnd === remembered && ok(w));
  if (prev) return prev;
  return free.find(ok) ?? null;
}
