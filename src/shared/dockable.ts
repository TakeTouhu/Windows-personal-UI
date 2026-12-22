import { findPreset, type DockIdentity } from './presets';
import type { Target } from './types';

export type { DockIdentity };

/** パネル上に表示できるか。できるならその窓の見分け方、できないなら画面に出す理由 */
export type Dockability = { ok: true; id: DockIdentity } | { ok: false; reason: string };

const no = (reason: string): Dockability => ({ ok: false, reason });
const exeName = (p: string) => (p.split(/[\\/]/).pop() ?? p).toLowerCase();
const isExe = (p: string) => /\.exe$/i.test(p);

/** ターミナルのタブとして開くことが多く、どの窓に出るか決まらないもの */
const TERMINALS = new Set(['cmd', 'powershell', 'terminal']);

export function dockability(target: Target | null): Dockability {
  if (!target) return no('登録先を選んでください');
  switch (target.kind) {
    case 'app':
      return { ok: true, id: { aumids: [target.appId], exes: target.exePath ? [exeName(target.exePath)] : [] } };
    case 'path':
      return isExe(target.path) ? { ok: true, id: { aumids: [], exes: [exeName(target.path)] } } : no('ファイルやフォルダーはパネル上に表示できません');
    case 'url':
      return no('URL はパネル上に表示できません');
    case 'system': {
      const p = findPreset(target.presetId);
      if (!p) return no('登録先を選んでください');
      if (p.dock) return { ok: true, id: p.dock };
      if (p.id === 'snip') return no('画面の切り取りは窓を持たないため、パネル上に表示できません');
      if (TERMINALS.has(p.id)) return no('ターミナルのタブとして開くため、パネル上に表示できません');
      switch (p.category) {
        case '管理ツール':
          return no('管理者の権限で動くため、パネル上に表示できません');
        case '設定':
          return no('設定のページはパネル上に表示できません');
        case 'フォルダ':
          return no('フォルダーはパネル上に表示できません');
        default:
          return no('窓を持たない操作のため、パネル上に表示できません');
      }
    }
  }
}
