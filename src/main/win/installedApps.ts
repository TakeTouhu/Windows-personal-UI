import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { InstalledApp } from '../../shared/types';

export interface ShortcutInfo {
  name: string;
  lnkPath: string;
  exePath?: string;
}

type Obj = Record<string, unknown>;

/** `Get-StartApps | ConvertTo-Json` の出力を読む。1 件だけだと配列でなくオブジェクトになる点に対応。 */
export function parseStartApps(json: string): Array<{ name: string; appId: string }> {
  const text = json.replace(/^\uFEFF/, '').trim();
  if (!text) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .filter((e): e is Obj => typeof e === 'object' && e !== null)
    .filter((e) => typeof e.Name === 'string' && typeof e.AppID === 'string' && e.Name !== '' && e.AppID !== '')
    .map((e) => ({ name: e.Name as string, appId: e.AppID as string }));
}

const key = (name: string) => name.trim().toLowerCase();
const UNINSTALL = /uninstall|アンインストール/i;

export function mergeApps(startApps: Array<{ name: string; appId: string }>, shortcuts: ShortcutInfo[]): InstalledApp[] {
  const usable = shortcuts.filter((s) => !UNINSTALL.test(s.name));
  const byName = new Map<string, ShortcutInfo>();
  for (const s of usable) if (!byName.has(key(s.name))) byName.set(key(s.name), s);

  const out = new Map<string, InstalledApp>();
  for (const a of startApps) {
    if (out.has(key(a.name))) continue;
    const s = byName.get(key(a.name));
    const app: InstalledApp = { name: a.name, appId: a.appId };
    if (s) {
      app.lnkPath = s.lnkPath;
      if (s.exePath) app.exePath = s.exePath;
    }
    out.set(key(a.name), app);
  }
  for (const s of usable) {
    if (out.has(key(s.name))) continue;
    const app: InstalledApp = { name: s.name, appId: s.lnkPath, lnkPath: s.lnkPath };
    if (s.exePath) app.exePath = s.exePath;
    out.set(key(s.name), app);
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'ja'));
}

function runStartApps(): Promise<string> {
  const script =
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress';
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 15000, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout) => resolve(err ? '' : stdout),
    );
  });
}

function collectLnk(dir: string, out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) collectLnk(p, out);
    else if (/\.lnk$/i.test(e.name)) out.push(p);
  }
}

function scanShortcuts(readShortcutTarget: (lnk: string) => string | null): ShortcutInfo[] {
  const roots = [
    process.env.ProgramData && path.join(process.env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    process.env.APPDATA && path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  ].filter((p): p is string => !!p);
  const files: string[] = [];
  for (const r of roots) collectLnk(r, files);
  return files.map((lnkPath) => {
    const info: ShortcutInfo = { name: path.basename(lnkPath).replace(/\.lnk$/i, ''), lnkPath };
    const target = readShortcutTarget(lnkPath);
    if (target && /\.exe$/i.test(target)) info.exePath = target;
    return info;
  });
}

/** インストール済みアプリ一覧（Windows のみ。他の OS では空）。片方の取得に失敗しても取れた方で返す。 */
export async function listInstalledApps(readShortcutTarget: (lnk: string) => string | null): Promise<InstalledApp[]> {
  if (process.platform !== 'win32') return [];
  const startApps = parseStartApps(await runStartApps());
  let shortcuts: ShortcutInfo[] = [];
  try {
    shortcuts = scanShortcuts(readShortcutTarget);
  } catch {
    shortcuts = [];
  }
  return mergeApps(startApps, shortcuts);
}
