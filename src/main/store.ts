import fs from 'node:fs';
import path from 'node:path';
import { defaultConfig, parseConfig, type ParseResult } from '../shared/config';
import type { Config } from '../shared/types';

export interface LoadResult {
  config: Config;
  notice: string | null;
}

export const BROKEN_NOTICE =
  '設定ファイルを読み込めなかったため、初期状態で起動しました（元のファイルは config.broken-*.json に退避しました）';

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

  load(): LoadResult {
    if (!fs.existsSync(this.file)) {
      const config = defaultConfig();
      this.save(config);
      return { config, notice: null };
    }
    const result = parseText(fs.readFileSync(this.file, 'utf8'));
    if (!result.ok) {
      fs.renameSync(this.file, path.join(this.dir, `config.broken-${stamp(this.now())}.json`));
      const config = defaultConfig();
      this.save(config);
      return { config, notice: BROKEN_NOTICE };
    }
    const notice = result.dropped > 0 ? `一部のグリッド（${result.dropped}件）が不正だったため除外しました` : null;
    return { config: result.config, notice };
  }

  save(config: Config): void {
    writeAtomic(this.file, JSON.stringify(config, null, 2));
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
