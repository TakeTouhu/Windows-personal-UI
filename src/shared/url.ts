const BLOCKED_SCHEMES = new Set(['javascript', 'data', 'file', 'vbscript', 'about', 'blob']);

/** グリッドに登録して開いてよい URL / URI か（http(s)、ms-settings: など） */
export function isLaunchableUrl(url: string): boolean {
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(url.trim());
  if (!m) return false;
  return !BLOCKED_SCHEMES.has(m[1].toLowerCase());
}
