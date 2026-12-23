import { useEffect, useRef, useState } from 'preact/hooks';
import { dockability } from '../shared/dockable';
import { PRESETS, type Preset } from '../shared/presets';
import { displayOf, type InstalledApp, type Target, type Tile, type TileDisplay, type Trigger } from '../shared/types';
import { isLaunchableUrl, normalizeUrlInput } from '../shared/url';
import { api } from './api';
import { HotkeyInput, isHotkeyTaken } from './HotkeyInput';
import { Sym } from './Sym';
import { useTileInfo } from './tileInfoCache';
import { describeTarget, labelFromPath, labelFromUrl, naturalLabel, NEW_TILE_LABEL } from './labels';

type Tab = 'app' | 'system' | 'path' | 'url';
type AppTarget = Extract<Target, { kind: 'app' }>;

const TABS: { id: Tab; label: string }[] = [
  { id: 'app', label: 'アプリ' },
  { id: 'system', label: 'Windows 機能' },
  { id: 'path', label: 'ファイル・フォルダー' },
  { id: 'url', label: 'URL' },
];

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
  /** 「追加」やドラッグで作ったばかりのグリッド（見出しが「グリッドに追加」になる） */
  isNew?: boolean;
  /** このグリッドに使えないホットキー（ほかのグリッドとパネル用） */
  takenHotkeys: string[];
  onCancel(): void;
  onSave(tile: Tile): void;
}

/** グリッドの登録ダイアログ。開く対象・表示名・呼び出し方・ホットキーを決める。 */
/** 一覧の項目の左に出す Windows のアイコン。画面に入ってから問い合わせる（アプリが多くても本体を待たせない） */
function ItemIcon({ target, symbol }: { target: Target; symbol: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setSeen(true);
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  const icon = useTileInfo(seen ? target : null)?.icon;
  return (
    <span class="item-icon" data-testid="item-icon" aria-hidden="true" ref={ref}>
      {icon ? <img src={icon} alt="" draggable={false} /> : <Sym name={symbol} size={18} />}
    </span>
  );
}

/** ダイアログの見出しと右上の × */
export function DialogHead({ title, onClose }: { title: string; onClose(): void }) {
  return (
    <div class="dialog-head">
      <div class="dialog-title" data-testid="dialog-title">
        {title}
      </div>
      <button type="button" class="icon-button icon-button--plain dialog-x" data-testid="dialog-close" aria-label="閉じる" title="閉じる" onClick={onClose}>
        <Sym name="close" />
      </button>
    </div>
  );
}

export function TileDialog({ tile, isNew = false, takenHotkeys, onCancel, onSave }: Props) {
  const t0 = tile.target;
  const [tab, setTab] = useState<Tab>(t0?.kind ?? 'system');
  const [label, setLabel] = useState(tile.label);
  const [trigger, setTrigger] = useState<Trigger>(tile.trigger);
  const [hotkey, setHotkey] = useState<string | null>(tile.hotkey);
  const [display, setDisplay] = useState<TileDisplay>(displayOf(tile));
  /** 「使う窓」で選んだタイトル。undefined は新しく開いた窓 */
  const [dockWindow, setDockWindow] = useState<string | undefined>(tile.dock?.window);
  const [dockChoices, setDockChoices] = useState<{ title: string }[]>([]);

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

  // パネル上に表示できない登録先にしたら、クリックで起動に戻す
  const dockable = dockability(target);
  useEffect(() => {
    if (!dockable.ok && display === 'dock') setDisplay('launch');
  }, [dockable.ok]);
  // 登録先を変えたら、使う窓は新しく開いた窓に戻す
  const targetKey = JSON.stringify(target);
  const firstTargetKey = useRef(targetKey);
  useEffect(() => {
    if (targetKey !== firstTargetKey.current) setDockWindow(undefined);
  }, [targetKey]);
  // 使う窓の一覧は、パネル上に表示を選んでいるときだけ問い合わせる
  useEffect(() => {
    if (display !== 'dock' || !target || !dockable.ok) return;
    let alive = true;
    api.listDockWindows(target).then(
      (w) => alive && setDockChoices(w),
      () => alive && setDockChoices([]),
    );
    return () => {
      alive = false;
    };
  }, [display, targetKey]);
  const shownChoices = dockWindow !== undefined && !dockChoices.some((c) => c.title === dockWindow) ? [...dockChoices, { title: dockWindow }] : dockChoices;
  const canSave = !(tab === 'url' && urlInvalid) && !hotkeyTaken;

  const save = () => {
    if (!canSave) return;
    const { display: _d, dock: _k, ...base } = tile;
    const next: Tile = { ...base, label: label.trim(), trigger, hotkey, target };
    if (display === 'dock') {
      next.display = 'dock';
      next.dock = { ...(dockWindow !== undefined ? { window: dockWindow } : {}), ...(tile.dock?.closed ? { closed: true } : {}) };
    }
    onSave(next);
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
      <div class="dialog" data-testid="tile-dialog" role="dialog" aria-modal="true" aria-label={isNew ? 'グリッドに追加' : 'グリッドを編集'} ref={dialogRef}>
        <form
          class="dialog-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <DialogHead title={isNew ? 'グリッドに追加' : 'グリッドを編集'} onClose={onCancel} />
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
                        <ItemIcon target={appTarget(a)} symbol="apps" />
                        <span class="item-name">{a.name}</span>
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
                          <ItemIcon target={{ kind: 'system', presetId: p.id }} symbol={p.symbol} />
                          <span class="item-name">{p.label}</span>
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
                    フォルダーを選ぶ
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
                <span>表示のしかた</span>
                <div class="display-tabs" role="tablist" aria-label="表示のしかた">
                  <button
                    type="button"
                    role="tab"
                    data-testid="display-launch"
                    aria-selected={display === 'launch'}
                    class={display === 'launch' ? 'tab tab--active' : 'tab'}
                    onClick={() => setDisplay('launch')}
                  >
                    クリックで起動
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="display-dock"
                    aria-selected={display === 'dock'}
                    aria-disabled={!dockable.ok}
                    disabled={!dockable.ok}
                    class={display === 'dock' ? 'tab tab--active' : 'tab'}
                    onClick={() => setDisplay('dock')}
                  >
                    パネル上に表示
                  </button>
                </div>
                {!dockable.ok && (
                  <div class="field-note" data-testid="dock-reason">
                    {dockable.reason}
                  </div>
                )}
              </div>
              {display === 'launch' ? (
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
              ) : (
                <div class="field">
                  <span>使う窓</span>
                  <div class="field-note" data-testid="dock-note">
                    アプリの窓をこのグリッドの位置に置きます。アプリにはそれぞれ最小の大きさがあり、グリッドより大きい場合ははみ出します。
                  </div>
                  <div class="dock-windows" role="group" aria-label="使う窓">
                    <button type="button" class="app-item" data-testid="dock-window-new" aria-pressed={dockWindow === undefined} onClick={() => setDockWindow(undefined)}>
                      <span class="item-icon" aria-hidden="true">
                        <Sym name="add_box" size={18} />
                      </span>
                      <span class="item-name">新しく開いた窓</span>
                    </button>
                    {shownChoices.map((c) => (
                      <button
                        type="button"
                        key={c.title}
                        class="app-item"
                        data-testid="dock-window-item"
                        data-title={c.title}
                        aria-pressed={dockWindow === c.title}
                        onClick={() => setDockWindow(c.title)}
                      >
                        {target && <ItemIcon target={target} symbol="web_asset" />}
                        <span class="item-name">{c.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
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
