const BLOCKED_SCHEMES = new Set(['javascript', 'data', 'file', 'vbscript', 'about', 'blob']);

/** グリッドに登録して開いてよい URL / URI か（http(s)、ms-settings: など） */
export function isLaunchableUrl(url: string): boolean {
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(url.trim());
  if (!m) return false;
  return !BLOCKED_SCHEMES.has(m[1].toLowerCase());
}

/** スキームとして読める先頭部分（example.com:8080 のポート番号は除く） */
const SCHEME_PREFIX = /^[a-z][a-z0-9+.-]*:(?!\d)/i;
/** ドメイン名らしい部分（host.tld、ポート番号つき可） */
const BARE_HOST = /^[^.\s]+(\.[^.\s]+)+(:\d+)?$/;

/** 入力された URL を整える。スキームのないドメイン名（www.example.com/…）には https:// を付ける。 */
export function normalizeUrlInput(input: string): string {
  const s = input.trim();
  if (!s || SCHEME_PREFIX.test(s) || /\s/.test(s)) return s;
  const host = s.split(/[/?#]/)[0];
  return BARE_HOST.test(host) ? `https://${s}` : s;
}
