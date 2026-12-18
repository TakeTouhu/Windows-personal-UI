import fs from 'node:fs';
import path from 'node:path';
import type { ImportResult } from '../shared/api';
import { defaultConfig, parseConfig, type ParseResult } from '../shared/config';
import type { Config } from '../shared/types';

export interface LoadResult {
  config: Config;
  notice: string | null;
}

export const BROKEN_NOTICE =
  '設定ファイルを読み込めなかったため、初期状態で起動しました（元のファイルは config.broken-*.json に退避しました）';
export const UNREADABLE_NOTICE = '設定ファイルを開けなかったため、初期状態で起動しました';
const NO_USABLE_TILES = '使えるグリッドがありませんでした';

const pad = (n: number) => String(n).padStart(2, '0');
function stamp(d: Date): string {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

/** 書き込み途中で壊れないよう、一時ファイルに書いてから置き換える */
function writeAtomic(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

function parseText(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { ok: false, error: 'JSONとして読み込めません' };
  }
  return parseConfig(raw);
}

export class ConfigStore {
  readonly file: string;

  constructor(
    private readonly dir: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.file = path.join(dir, 'config.json');
  }

  /** 起動時の読み込み。どんなファイルでも例外は投げず、元のファイルは消さずに残す。 */
  load(): LoadResult {
    let text: string;
    try {
      text = fs.readFileSync(this.file, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
        const config = defaultConfig();
        this.trySave(config);
        return { config, notice: null };
      }
      // 開けない（ほかのプログラムが使用中など）: 上書きされても戻せるよう写しを残し、既定の配置で動かす
      this.keepCopy('broken');
      return { config: defaultConfig(), notice: UNREADABLE_NOTICE };
    }
    const result = parseText(text);
    if (!result.ok) {
      this.moveAside('broken');
      const config = defaultConfig();
      this.trySave(config);
      return { config, notice: BROKEN_NOTICE };
    }
    const fixed = result.dropped + result.repaired;
    if (fixed > 0) {
      const copy = this.keepCopy('repaired');
      this.trySave(result.config);
      const where = copy ? `（元のファイルは ${path.basename(copy)} に残しました）` : '';
      return { config: result.config, notice: `設定ファイルの不正な部分（${fixed}件）を直して起動しました${where}` };
    }
    return { config: result.config, notice: null };
  }

  /**
   * 配置の読み込み（インポート）。使えるグリッドが 1 つもないファイルは断る。
   * 読み込める場合は、置き換える前の設定を config.before-import-*.json に残す。
   */
  prepareImport(file: string): ImportResult {
    const r = readConfigFile(file);
    if (!r.ok) return r;
    if (r.config.tiles.length === 0 && r.dropped > 0) return { ok: false, error: NO_USABLE_TILES };
    this.keepCopy('before-import');
    return { ok: true, config: r.config, dropped: r.dropped };
  }

  save(config: Config): void {
    writeAtomic(this.file, JSON.stringify(config, null, 2));
  }

  private trySave(config: Config): void {
    try {
      this.save(config);
    } catch {
      // 保存できなくても起動は続ける（あとで保存するときに画面で知らせる）
    }
  }

  private backupPath(kind: string): string {
    return path.join(this.dir, `config.${kind}-${stamp(this.now())}.json`);
  }

  /** 今の設定ファイルの写しを残す。残せたらそのパス。 */
  private keepCopy(kind: string): string | null {
    const dest = this.backupPath(kind);
    try {
      fs.copyFileSync(this.file, dest);
      return dest;
    } catch {
      return null;
    }
  }

  /** 読めない設定ファイルを脇へ移す（移せなければ写しを残す） */
  private moveAside(kind: string): void {
    try {
      fs.renameSync(this.file, this.backupPath(kind));
    } catch {
      this.keepCopy(kind);
    }
  }
}

/** 設定の読み込み（インポート）用。例外は投げない。 */
export function readConfigFile(file: string): ParseResult {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return { ok: false, error: 'ファイルを読み込めません' };
  }
  return parseText(text);
}

/** 設定の書き出し用（整形 JSON） */
export function writeConfigFile(file: string, config: Config): void {
  writeAtomic(file, JSON.stringify(config, null, 2));
}
