import { findPreset, type KnownFolder } from '../shared/presets';
import type { TargetInfo } from '../shared/tileInfo';
import type { Target } from '../shared/types';

/** アイコンの大きさ（px）。画面では 20〜24px で表示するので、高解像度の画面でもにじまない大きさ */
export const ICON_PX = 64;

/** Electron や Windows に依存する部分。テストでは差し替える */
export interface TileInfoDeps {
  /** Windows のシェルからアイコンを取り、PNG にして返す。取れなければ null */
  shellIcon(name: string, size: number): Buffer | null;
  /** 拡張子・ファイルのアイコン（Electron の app.getFileIcon）を data URL で返す */
  fileIcon(path: string): Promise<string | null>;
  stat(path: string): Promise<'dir' | 'file' | null>;
  knownFolder(name: KnownFolder): string | null;
  systemRoot: string;
}

const PRESET_ROOT = /^C:\\Windows(?=\\|$)/i;

/** Windows のシェルにアイコンを問い合わせる名前の候補（先頭から試す） */
export function iconSourcesFor(target: Target, systemRoot: string): string[] {
  switch (target.kind) {
    case 'app':
      return [`shell:AppsFolder\\${target.appId}`, target.lnkPath, target.exePath].filter((s): s is string => !!s);
    case 'path':
      return [target.path];
    case 'url':
      return [];
    case 'system': {
      const p = findPreset(target.presetId);
      return p ? p.iconSources.map((s) => s.replace(PRESET_ROOT, () => systemRoot)) : [];
    }
  }
}

/** ファイルシステムのパスか（shell: の名前ではないか） */
const isFilePath = (s: string) => /^[a-zA-Z]:\\/.test(s) || s.startsWith('\\\\');

async function safe<T>(f: () => T | Promise<T>, fallback: T): Promise<T> {
  try {
    return await f();
  } catch {
    return fallback;
  }
}

/** 登録先のアイコン・フォルダーかどうか・実際の場所を調べる関数を作る。同じ登録先は 1 回だけ調べる */
export function createTileInfoResolver(deps: TileInfoDeps): (target: Target) => Promise<TargetInfo> {
  const cache = new Map<string, Promise<TargetInfo>>();

  async function resolve(target: Target): Promise<TargetInfo> {
    const preset = target.kind === 'system' ? findPreset(target.presetId) : undefined;
    const location = preset?.folder ? await safe(() => deps.knownFolder(preset.folder!), null) : null;

    // stat は別スレッドで動くが、シェルへの問い合わせは本体を止める。つながらないネットワークの場所などで
    // 何十秒も固まらないよう、ファイルのパスは先に stat で確かめ、見つからないものには問い合わせない
    const stats = new Map<string, 'dir' | 'file' | null>();
    const statOf = async (p: string) => {
      if (!stats.has(p)) stats.set(p, await safe(() => deps.stat(p), null));
      return stats.get(p)!;
    };

    let isDir: boolean | null = null;
    if (target.kind === 'path') {
      const st = await statOf(target.path);
      isDir = st === 'dir' ? true : st === 'file' ? false : null;
    } else if (preset?.kind === 'DIR') {
      isDir = true;
    }

    const sources: string[] = [];
    for (const s of iconSourcesFor(target, deps.systemRoot)) {
      if (!isFilePath(s) || (await statOf(s)) !== null) sources.push(s);
    }
    if (location) sources.push(location);

    let icon: string | null = null;
    for (const s of sources) {
      const png = await safe(() => deps.shellIcon(s, ICON_PX), null);
      if (png) {
        icon = `data:image/png;base64,${png.toString('base64')}`;
        break;
      }
    }
    if (!icon) {
      const files = target.kind === 'url' ? [`${deps.systemRoot}\\mypanel.url`] : sources.filter(isFilePath);
      for (const f of files) {
        icon = await safe(() => deps.fileIcon(f), null);
        if (icon) break;
      }
    }
    return { icon, isDir, location };
  }

  return (target) => {
    const key = JSON.stringify(target);
    let hit = cache.get(key);
    if (!hit) {
      hit = resolve(target);
      cache.set(key, hit);
    }
    return hit;
  };
}
