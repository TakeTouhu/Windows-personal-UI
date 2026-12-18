export interface KeyLike {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

const NAMED: Record<string, string> = {
  Space: 'Space',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Minus: '-',
  Equal: '=',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Backquote: '`',
};

function keyName(code: string): string | null {
  let m: RegExpExecArray | null;
  if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
  if ((m = /^Digit([0-9])$/.exec(code))) return m[1];
  if ((m = /^Numpad([0-9])$/.exec(code))) return `num${m[1]}`;
  if ((m = /^F([1-9]|1[0-9]|2[0-4])$/.exec(code))) return `F${m[1]}`;
  return NAMED[code] ?? null;
}

/** キー入力を Electron のアクセラレータ文字列にする。ホットキーとして使えない入力は null。 */
export function acceleratorFromKeyEvent(e: KeyLike): string | null {
  const key = keyName(e.code);
  if (!key) return null;
  const isFunctionKey = /^F\d+$/.test(key);
  if (!isFunctionKey && !e.ctrlKey && !e.altKey && !e.metaKey) return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Control');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Super');
  parts.push(key);
  return parts.join('+');
}

/** 画面表示用: Control+Alt+Space → Ctrl + Alt + Space */
export function formatAccelerator(acc: string): string {
  return acc
    .split('+')
    .map((p) => (p === 'Control' ? 'Ctrl' : p === 'Super' ? 'Win' : p))
    .join(' + ');
}

const MODIFIER_ALIASES: Record<string, string> = {
  control: 'control',
  ctrl: 'control',
  commandorcontrol: 'control',
  cmdorctrl: 'control',
  alt: 'alt',
  option: 'alt',
  altgr: 'altgr',
  shift: 'shift',
  super: 'super',
  meta: 'super',
  win: 'super',
  command: 'super',
  cmd: 'super',
};
const MODIFIER_ORDER = ['control', 'alt', 'altgr', 'shift', 'super'];

function canonicalAccelerator(acc: string): string {
  const parts = acc.split('+').map((p) => p.trim().toLowerCase()).filter(Boolean);
  const key = parts.pop() ?? '';
  const mods = new Set(parts.map((p) => MODIFIER_ALIASES[p] ?? p));
  const ordered = [...mods].sort((a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b));
  return [...ordered, key].join('+');
}

/** 2 つのアクセラレータが同じキーの組み合わせか（大文字小文字・別名・修飾キーの順序を無視） */
export function sameAccelerator(a: string, b: string): boolean {
  return canonicalAccelerator(a) === canonicalAccelerator(b);
}

const CANONICAL_MODIFIER: Record<string, string> = { control: 'Control', alt: 'Alt', shift: 'Shift', super: 'Super' };

/** 記録欄が作れるキー名（小文字 → 表記） */
const KEY_NAMES: Map<string, string> = (() => {
  const m = new Map<string, string>();
  const add = (k: string) => m.set(k.toLowerCase(), k);
  for (let c = 65; c <= 90; c++) add(String.fromCharCode(c));
  for (let d = 0; d <= 9; d++) {
    add(String(d));
    add(`num${d}`);
  }
  for (let f = 1; f <= 24; f++) add(`F${f}`);
  for (const v of Object.values(NAMED)) add(v);
  return m;
})();

/**
 * 設定ファイルなどから来たアクセラレータを、記録欄と同じ規則で確かめて同じ表記にする。
 * 記録欄で作れないもの（修飾キーなしの文字キー、Shift だけ、知らないキー名など）は null。
 */
export function normalizeAccelerator(acc: string): string | null {
  const parts = acc.split('+').map((p) => p.trim()).filter(Boolean);
  const last = parts.pop();
  const key = last ? KEY_NAMES.get(last.toLowerCase()) : undefined;
  if (!key) return null;
  const mods = new Set<string>();
  for (const p of parts) {
    const m = MODIFIER_ALIASES[p.toLowerCase()];
    if (!m || !CANONICAL_MODIFIER[m]) return null;
    mods.add(m);
  }
  const isFunctionKey = /^F\d+$/.test(key);
  if (!isFunctionKey && !mods.has('control') && !mods.has('alt') && !mods.has('super')) return null;
  return [...MODIFIER_ORDER.filter((m) => mods.has(m)).map((m) => CANONICAL_MODIFIER[m]), key].join('+');
}
