import { useEffect, useRef, useState } from 'preact/hooks';
import { PRESETS, type Preset } from '../shared/presets';
import { TILE_COLORS, type InstalledApp, type Target, type Tile, type TileColor, type Trigger } from '../shared/types';
import { isLaunchableUrl, normalizeUrlInput } from '../shared/url';
import { api } from './api';
import { HotkeyInput, isHotkeyTaken } from './HotkeyInput';
import { describeTarget, labelFromPath, labelFromUrl, naturalLabel, NEW_TILE_LABEL } from './labels';

type Tab = 'app' | 'system' | 'path' | 'url';
type AppTarget = Extract<Target, { kind: 'app' }>;

const TABS: { id: Tab; label: string }[] = [
  { id: 'app', label: 'アプリ' },
  { id: 'system', label: 'Windows の機能' },
  { id: 'path', label: 'ファイル・フォルダ' },
  { id: 'url', label: 'URL' },
];

const COLOR_NAMES: Record<TileColor, string> = {
  slate: 'グレー',
  blue: '青',
  teal: '青緑',
  green: '緑',
  amber: '黄',
  orange: 'オレンジ',
  red: 'ピンク',
  purple: '紫',
};

const PRESET_GROUPS: [string, Preset[]][] = (() => {
  const groups = new Map<string, Preset[]>();
  for (const p of PRESETS) groups.set(p.category, [...(groups.get(p.category) ?? []), p]);
  return [...groups];
})();

/** 前後の空白と、「パスのコピー」で付く両端の " を取り除く */
function cleanPath(p: string): string {
  const t = p.trim();
  return (t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1) : t).trim();
}

function appTarget(a: InstalledApp): AppTarget {
  const t: AppTarget = { kind: 'app', appId: a.appId, name: a.name };
  if (a.lnkPath) t.lnkPath = a.lnkPath;
  if (a.exePath) t.exePath = a.exePath;
  return t;
}

const fold = (s: string) => s.normalize('NFKC').toLowerCase();

interface Props {
  tile: Tile;
  /** このグリッドに使えないホットキー（ほかのグリッドとパネル用） */
  takenHotkeys: string[];
  onCancel(): void;
  onSave(tile: Tile): void;
}

/** グリッドの登録ダイアログ。開く対象・表示名・色・呼び出し方・ホットキーを決める。 */
export function TileDialog({ tile, takenHotkeys, onCancel, onSave }: Props) {
  const t0 = tile.target;
  const [tab, setTab] = useState<Tab>(t0?.kind ?? 'system');
  const [label, setLabel] = useState(tile.label);
  const [color, setColor] = useState<TileColor>(tile.color);
  const [trigger, setTrigger] = useState<Trigger>(tile.trigger);
  const [hotkey, setHotkey] = useState<string | null>(tile.hotkey);

  // タブごとの入力
  const [app, setApp] = useState<AppTarget | null>(t0?.kind === 'app' ? t0 : null);
  const [presetId, setPresetId] = useState<string | null>(t0?.kind === 'system' ? t0.presetId : null);
  const [path, setPath] = useState(t0?.kind === 'path' ? t0.path : '');
  const [args, setArgs] = useState(t0?.kind === 'path' ? (t0.args ?? '') : '');
  const [url, setUrl] = useState(t0?.kind === 'url' ? t0.url : '');

  const [apps, setApps] = useState<InstalledApp[] | null>(null);
  const [query, setQuery] = useState('');
  const appsRequested = useRef(false);
  useEffect(() => {
    if (tab !== 'app' || appsRequested.current) return;
    appsRequested.current = true;
    api.listInstalledApps().then(setApps, () => setApps([]));
  }, [tab]);

  // 表示名は「空」「新しいグリッド」「直前に自動で入れた名前」のときだけ自動で入れる
  const labelRef = useRef(label);
  labelRef.current = label;
  const lastAuto = useRef<string | null>(t0 && naturalLabel(t0) === tile.label ? tile.label : null);
  const autoLabel = (next: string) => {
    const cur = labelRef.current;
    if (!next || !(cur.trim() === '' || cur === NEW_TILE_LABEL || cur === lastAuto.current)) return;
    lastAuto.current = next;
    labelRef.current = next;
    setLabel(next);
  };

  const urlValue = normalizeUrlInput(url);
  const urlInvalid = urlValue !== '' && !isLaunchableUrl(urlValue);

  const tabTarget = ((): Target | null => {
    switch (tab) {
      case 'app':
        return app;
      case 'system':
        return presetId ? { kind: 'system', presetId } : null;
      case 'path': {
        const p = cleanPath(path);
        if (!p) return null;
        const a = args.trim();
        return a ? { kind: 'path', path: p, args: a } : { kind: 'path', path: p };
      }
      case 'url':
        return urlValue && !urlInvalid ? { kind: 'url', url: urlValue } : null;
    }
  })();
  // 選んでいるタブで何も決めていなければ、今の登録先のまま
  const target = tabTarget ?? t0;
  const hotkeyTaken = isHotkeyTaken(hotkey, takenHotkeys);
  const canSave = !(tab === 'url' && urlInvalid) && !hotkeyTaken;

  const save = () => {
    if (!canSave) return;
    onSave({ ...tile, label: label.trim(), color, trigger, hotkey, target });
  };

  const browse = async (kind: 'file' | 'folder') => {
    const p = await api.pickPath(kind);
    if (!p) return;
    setPath(p);
    autoLabel(labelFromPath(p));
  };

  // 開いたとき、選ばれているプリセットが見える位置までスクロールする
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dialogRef.current?.querySelector('.preset[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }, []);

  const shownApps = apps && query.trim() ? apps.filter((a) => fold(a.name).includes(fold(query.trim()))) : apps;

  return (
    <div class="dialog-backdrop">
      <div class="dialog" data-testid="tile-dialog" role="dialog" aria-modal="true" aria-label="グリッドの登録" ref={dialogRef}>
        <form
          class="dialog-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div class="dialog-title">グリッドの登録</div>
          <div class="dialog-current" data-testid="dialog-target">
            登録先: {describeTarget(target)}
          </div>
          <div class="tabs" role="tablist">
            {TABS.map((t) => (
              <button
                type="button"
                role="tab"
                key={t.id}
                data-testid={`tab-${t.id}`}
                aria-selected={tab === t.id}
                class={tab === t.id ? 'tab tab--active' : 'tab'}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div class="dialog-body">
            {tab === 'app' && (
              <div class="tab-panel">
                <input
                  type="search"
                  data-testid="app-search"
                  placeholder="アプリを検索"
                  value={query}
                  onInput={(e) => setQuery(e.currentTarget.value)}
                />
                <div class="app-list">
                  {shownApps === null ? (
                    <div class="list-note">読み込み中…</div>
                  ) : apps!.length === 0 ? (
                    <div class="list-note">アプリが見つかりませんでした</div>
                  ) : shownApps.length === 0 ? (
                    <div class="list-note">一致するアプリがありません</div>
                  ) : (
                    shownApps.map((a) => (
                      <button
                        type="button"
                        key={a.appId}
                        class="app-item"
                        data-testid="app-item"
                        data-app-id={a.appId}
                        aria-pressed={app?.appId === a.appId}
                        onClick={() => {
                          setApp(appTarget(a));
                          autoLabel(a.name);
                        }}
                      >
                        {a.name}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            {tab === 'system' && (
              <div class="tab-panel">
                {PRESET_GROUPS.map(([category, presets]) => (
                  <div class="preset-group" key={category}>
                    <div class="preset-heading">{category}</div>
                    <div class="preset-grid">
                      {presets.map((p) => (
                        <button
                          type="button"
                          key={p.id}
                          class="preset"
                          data-testid={`preset-${p.id}`}
                          aria-pressed={presetId === p.id}
                          onClick={() => {
                            setPresetId(p.id);
                            autoLabel(p.label);
                          }}
                        >
                          <span class="preset-glyph" aria-hidden="true">
                            {p.glyph}
                          </span>
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === 'path' && (
              <div class="tab-panel">
                <label class="field">
                  <span>場所</span>
                  <input
                    type="text"
                    data-testid="path-input"
                    placeholder="C:\フォルダ\ファイル"
                    value={path}
                    onInput={(e) => {
                      const v = e.currentTarget.value;
                      setPath(v);
                      const p = cleanPath(v);
                      if (p) autoLabel(labelFromPath(p));
                    }}
                  />
                </label>
                <div class="button-row">
                  <button type="button" data-testid="browse-file" onClick={() => void browse('file')}>
                    ファイルを選ぶ
                  </button>
                  <button type="button" data-testid="browse-folder" onClick={() => void browse('folder')}>
                    フォルダを選ぶ
                  </button>
                </div>
                <label class="field">
                  <span>引数（任意）</span>
                  <input type="text" data-testid="args-input" value={args} onInput={(e) => setArgs(e.currentTarget.value)} />
                </label>
              </div>
            )}

            {tab === 'url' && (
              <div class="tab-panel">
                <label class="field">
                  <span>URL</span>
                  <input
                    type="text"
                    data-testid="url-input"
                    placeholder="https://"
                    value={url}
                    aria-invalid={urlInvalid}
                    onInput={(e) => {
                      const v = e.currentTarget.value;
                      setUrl(v);
                      const u = normalizeUrlInput(v);
                      if (u && isLaunchableUrl(u)) autoLabel(labelFromUrl(u));
                    }}
                  />
                </label>
                {urlInvalid && (
                  <div class="field-error" data-testid="url-error" role="alert">
                    このURLは登録できません
                  </div>
                )}
              </div>
            )}

            <div class="common-fields">
              <label class="field">
                <span>表示名</span>
                <input type="text" data-testid="label-input" value={label} onInput={(e) => setLabel(e.currentTarget.value)} />
              </label>
              <div class="field">
                <span>色</span>
                <div class="swatches">
                  {TILE_COLORS.map((c) => (
                    <button
                      type="button"
                      key={c}
                      class="swatch"
                      data-testid={`color-${c}`}
                      title={COLOR_NAMES[c]}
                      aria-label={COLOR_NAMES[c]}
                      aria-pressed={color === c}
                      onClick={() => setColor(c)}
                    >
                      <span class={`swatch-color tile--${c}`} />
                    </button>
                  ))}
                </div>
              </div>
              <div class="field">
                <span>呼び出し方</span>
                <div class="segmented">
                  <button type="button" data-testid="trigger-double" aria-pressed={trigger === 'double'} onClick={() => setTrigger('double')}>
                    ダブルクリック
                  </button>
                  <button type="button" data-testid="trigger-single" aria-pressed={trigger === 'single'} onClick={() => setTrigger('single')}>
                    クリック
                  </button>
                </div>
              </div>
              <div class="field">
                <span>ホットキー</span>
                <HotkeyInput value={hotkey} onChange={setHotkey} taken={takenHotkeys} />
              </div>
            </div>
          </div>

          <div class="dialog-actions">
            <button type="button" data-testid="dialog-cancel" onClick={onCancel}>
              キャンセル
            </button>
            <button type="submit" class="primary" data-testid="dialog-save" disabled={!canSave}>
              保存
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
