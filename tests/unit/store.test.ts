import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { defaultConfig } from '../../src/shared/config';
import { BROKEN_NOTICE, ConfigStore, readConfigFile } from '../../src/main/store';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-'));
});

test('missing file → defaults and writes them', () => {
  const s = new ConfigStore(dir);
  expect(s.load()).toEqual({ config: defaultConfig(), notice: null });
  expect(JSON.parse(fs.readFileSync(s.file, 'utf8'))).toEqual(defaultConfig());
});

test('save then load round-trips, no temp file left behind', () => {
  const s = new ConfigStore(dir);
  const c = defaultConfig();
  c.tiles[0].label = '日本語 ラベル';
  s.save(c);
  expect(new ConfigStore(dir).load().config).toEqual(c);
  expect(fs.readdirSync(dir)).toEqual(['config.json']);
});

test('broken JSON is moved aside with timestamp and defaults are used', () => {
  fs.writeFileSync(path.join(dir, 'config.json'), '{ not json');
  const s = new ConfigStore(dir, () => new Date(2026, 11, 18, 9, 5, 7));
  expect(s.load()).toEqual({ config: defaultConfig(), notice: BROKEN_NOTICE });
  expect(fs.readFileSync(path.join(dir, 'config.broken-20261218-090507.json'), 'utf8')).toBe('{ not json');
});

test('unsupported version is also moved aside', () => {
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ version: 9 }));
  expect(new ConfigStore(dir).load().notice).toBe(BROKEN_NOTICE);
});

test('dropped tiles are reported', () => {
  const c = defaultConfig();
  c.tiles.push({ ...c.tiles[0], id: 'dup-overlap' });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(c));
  expect(new ConfigStore(dir).load().notice).toBe('一部のグリッド（1件）が不正だったため除外しました');
});

test('readConfigFile reports unreadable JSON without throwing', () => {
  fs.writeFileSync(path.join(dir, 'x.json'), 'nope');
  expect(readConfigFile(path.join(dir, 'x.json'))).toEqual({ ok: false, error: 'JSONとして読み込めません' });
});
