import path from 'node:path';
import { findPreset } from '../shared/presets';
import type { LaunchResult, Target } from '../shared/types';
import { isLaunchableUrl } from '../shared/url';

/** OS への操作を差し替え可能にした依存（本番は Electron の shell / child_process） */
export interface LaunchDeps {
  /** Electron shell.openPath と同じく、失敗時はメッセージ、成功時は '' を返す */
  openPath(p: string): Promise<string>;
  openExternal(url: string): Promise<void>;
  /**
   * Explorer と同じ方法で起動する（本番は ShellExecuteW）。params は入力どおりの引数文字列、
   * cwd は作業フォルダ。起動できなければ reject する。
   */
  shellExecute(file: string, params: string, cwd?: string): Promise<void>;
  /** 起動済みのウィンドウを前面に出せたら true */
  focusExisting(exePath: string): boolean;
}

/** 空白区切り。ダブルクォートで囲んだ部分は 1 つの引数（クォート自体は除く）。 */
export function splitArgs(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuote = false;
  let has = false;
  for (const ch of s) {
    if (ch === '"') {
      inQuote = !inQuote;
      has = true;
    } else if (/\s/.test(ch) && !inQuote) {
      if (has) out.push(cur);
      cur = '';
      has = false;
    } else {
      cur += ch;
      has = true;
    }
  }
  if (has) out.push(cur);
  return out;
}

/** 固定の引数（プリセット）を 1 つの文字列にする。空白や " を含むものは囲む。 */
function joinArgs(args: string[]): string {
  return args.map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)).join(' ');
}

const isExe = (p: string) => /\.exe$/i.test(p);
const OK: LaunchResult = { ok: true, focused: false };
const FOCUSED: LaunchResult = { ok: true, focused: true };

async function openPath(p: string, deps: LaunchDeps): Promise<LaunchResult> {
  const err = await deps.openPath(p);
  return err ? { ok: false, error: err } : OK;
}

async function run(target: Target, deps: LaunchDeps): Promise<LaunchResult> {
  switch (target.kind) {
    case 'app':
      if (target.exePath && deps.focusExisting(target.exePath)) return FOCUSED;
      if (target.lnkPath) return openPath(target.lnkPath, deps);
      await deps.shellExecute('explorer.exe', `shell:AppsFolder\\${target.appId}`);
      return OK;
    case 'path':
      if (isExe(target.path) && deps.focusExisting(target.path)) return FOCUSED;
      if (target.args && target.args.trim() !== '') {
        // 引数はファイルの種類を問わず、入力された文字列のまま渡す。作業フォルダはファイルのある場所
        await deps.shellExecute(target.path, target.args.trim(), path.win32.dirname(target.path));
        return OK;
      }
      return openPath(target.path, deps);
    case 'url':
      if (!isLaunchableUrl(target.url)) return { ok: false, error: 'このURLは開けません' };
      await deps.openExternal(target.url);
      return OK;
    case 'system': {
      const preset = findPreset(target.presetId);
      if (!preset) return { ok: false, error: `不明な機能です: ${target.presetId}` };
      if (preset.command.type === 'uri') await deps.openExternal(preset.command.uri);
      else await deps.shellExecute(preset.command.file, joinArgs(preset.command.args));
      return OK;
    }
  }
}

export async function launch(target: Target, deps: LaunchDeps): Promise<LaunchResult> {
  try {
    return await run(target, deps);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
