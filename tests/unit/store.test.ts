import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { defaultConfig } from '../../src/shared/config';
import { BROKEN_NOTICE, ConfigStore, readConfigFile, UNREADABLE_NOTICE } from '../../src/main/store';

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

test('a repaired config keeps the original as config.repaired-*.json, writes the repair back and says so once', () => {
  const file = path.join(dir, 'config.json');
  const c = defaultConfig();
  c.tiles.push({ ...c.tiles[0], id: 'dup-overlap' });
  c.tiles[1].hotkey = 'A';
  fs.writeFileSync(file, JSON.stringify(c));
  const original = fs.readFileSync(file, 'utf8');
  const r = new ConfigStore(dir, () => new Date(2026, 11, 18, 9, 5, 7)).load();
  expect(r.notice).toBe('設定ファイルの不正な部分（2件）を直して起動しました（元のファイルは config.repaired-20261218-090507.json に残しました）');
  expect(fs.readFileSync(path.join(dir, 'config.repaired-20261218-090507.json'), 'utf8')).toBe(original);
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).tiles).toHaveLength(5);
  expect(new ConfigStore(dir).load().notice).toBeNull();
});

test('an unreadable config file does not stop startup', () => {
  fs.mkdirSync(path.join(dir, 'config.json'));
  const r = new ConfigStore(dir).load();
  expect(r.config).toEqual(defaultConfig());
  expect(r.notice).toBe(UNREADABLE_NOTICE);
});

test('import keeps a copy of the current config first', () => {
  const s = new ConfigStore(dir, () => new Date(2026, 11, 18, 10, 0, 0));
  s.load();
  const before = fs.readFileSync(s.file, 'utf8');
  const input = path.join(dir, 'in.json');
  fs.writeFileSync(input, JSON.stringify({ ...defaultConfig(), tiles: [defaultConfig().tiles[0]] }));
  const r = s.prepareImport(input);
  expect(r.ok && r.config.tiles).toHaveLength(1);
  expect(r.ok && r.dropped).toBe(0);
  expect(fs.readFileSync(path.join(dir, 'config.before-import-20261218-100000.json'), 'utf8')).toBe(before);
});

test('an import with no usable grids is refused and nothing is backed up', () => {
  const s = new ConfigStore(dir);
  s.load();
  const input = path.join(dir, 'bad.json');
  fs.writeFileSync(input, JSON.stringify({ version: 1, tiles: [{ id: 'x' }, { id: 'y', x: 0 }] }));
  expect(s.prepareImport(input)).toEqual({ ok: false, error: '使えるグリッドがありませんでした' });
  expect(fs.readdirSync(dir).sort()).toEqual(['bad.json', 'config.json']);
  const empty = path.join(dir, 'empty.json');
  fs.writeFileSync(empty, JSON.stringify({ version: 1, tiles: [] }));
  expect(s.prepareImport(empty).ok).toBe(true);
});

test('readConfigFile reports unreadable JSON without throwing', () => {
  fs.writeFileSync(path.join(dir, 'x.json'), 'nope');
  expect(readConfigFile(path.join(dir, 'x.json'))).toEqual({ ok: false, error: 'JSONとして読み込めません' });
});
