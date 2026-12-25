import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { gridUnits } from '../shared/dockGeometry';
import { applyQuickSize, findAddSpot, findFreeSpot, matchSize, minUnits, type MatchMode } from '../shared/layout';
import type { SystemStats } from '../shared/stats';
import { firstMatch, inCategory, matchesQuery, type Category } from '../shared/tileInfo';
import { GRID_PAD, type QuickSize, type Config, type DockState, type HotkeyStatus, type Point, type Rect, type Settings, type Tile } from '../shared/types';
import { api } from './api';
import { Header } from './Header';
import { labelFromPath, NEW_TILE_LABEL } from './labels';
import { hotkeyFailMessage, launchFailMessage } from './messages';
import { Panel, type Mode } from './Panel';
import { SettingsDialog } from './SettingsDialog';
import { StatusBar } from './StatusBar';
import { EMPTY_STATUS, MIN_SHOW_MS, pushStatus, tickStatus, type StatusMsg, type StatusState } from './statusQueue';
import { TileDialog } from './TileDialog';
import { useTileInfos } from './tileInfoCache';

const DROP_TILE_SIZE = 6;
const STATS_INTERVAL_MS = 2000;

type MatchStage = null | { kind: 'pick-ref' } | { kind: 'pick-mode'; refId: string };

const MATCH_FAIL = {
  overlap: 'ほかのグリッドと重なるため、サイズを合わせられません',
  'out-of-bounds': 'パネルからはみ出すため、サイズを合わせられません',
} as const;

const QUICK_FAIL = {
  overlap: 'ほかのグリッドと重なるため、大きさを変えられません',
  'out-of-bounds': 'パネルからはみ出すため、大きさを変えられません',
} as const;

const NO_SPACE = '空いている場所がありません。配置を編集で場所を空けてください';

const info = (text: string): StatusMsg => ({ text, error: false });
const fail = (text: string): StatusMsg => ({ text, error: true });

/** 登録できなかったホットキーの知らせ */
function hotkeyFailures(config: Config, status: HotkeyStatus): StatusMsg[] {
  const msgs: StatusMsg[] = [];
  if (!status.panel) msgs.push(fail(hotkeyFailMessage(config.settings.panelHotkey)));
  for (const id of status.failedTileIds) {
    const hk = config.tiles.find((t) => t.id === id)?.hotkey;
    if (hk) msgs.push(fail(hotkeyFailMessage(hk)));
  }
  return msgs;
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [mode, setMode] = useState<Mode>('normal');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialogTileId, setDialogTileId] = useState<string | null>(null);
  /** 「追加」やドラッグで作ったばかりで、まだ登録していないグリッド。登録をキャンセルしたら消す */
  const [pendingNewId, setPendingNewId] = useState<string | null>(null);
  const [gesture, setGesture] = useState(false);
  const [match, setMatch] = useState<MatchStage>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [panelVisible, setPanelVisible] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category>('all');
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [status, setStatus] = useState<StatusState>(EMPTY_STATUS);
  const [dockStates, setDockStates] = useState<Record<string, DockState>>({});
  /** パネルの縮小率。貼り付けるアプリの最小の大きさ（DIP）を CSS px に直すのに使う */
  const [zoom, setZoom] = useState(1);
  const searchRef = useRef<HTMLInputElement>(null);

  const visibleRef = useRef(panelVisible);
  visibleRef.current = panelVisible;

  const say = useCallback((...msgs: StatusMsg[]) => {
    setStatus((s) => pushStatus(s, msgs, Date.now(), visibleRef.current));
  }, []);

  const changeMode = useCallback((m: Mode) => {
    setMode(m);
    setSelectedId(null);
    setMatch(null);
    if (m === 'edit') {
      // 編集モードに入ると絞り込みは解除する
      setQuery('');
      setCategory('all');
      searchRef.current?.blur();
    }
  }, []);

  /** 状態を更新して保存する。保存結果（ホットキーの登録状況）を返す。 */
  const commit = useCallback(
    async (next: Config) => {
      setConfig(next);
      try {
        return await api.saveConfig(next);
      } catch {
        say(fail('設定を保存できませんでした'));
        return null;
      }
    },
    [say],
  );

  useEffect(() => {
    api.getState().then(({ config, notice, hotkeyStatus, visible, dockStates, zoom }) => {
      setZoom(zoom ?? 1);
      setConfig(config);
      setDockStates(dockStates ?? {});
      setPanelVisible(visible);
      visibleRef.current = visible;
      say(...(notice ? [info(notice)] : []), ...hotkeyFailures(config, hotkeyStatus));
    });
    return api.onEvent((e) => {
      if (e.type === 'shown') setPanelVisible(true);
      if (e.type === 'hidden') setPanelVisible(false);
      if (e.type === 'panel-size') setConfig((c) => (c ? { ...c, settings: { ...c.settings, panelSize: e.panelSize, panelHeight: e.panelHeight } } : c));
      // 本体が、貼り付けるアプリが入るようにグリッドを広げた
      if (e.type === 'tiles') setConfig((c) => (c ? { ...c, tiles: e.tiles } : c));
      if (e.type === 'zoom') setZoom(e.zoom);
      if (e.type === 'dock-state') {
        setDockStates(e.states);
        if (e.notice) say(info(e.notice));
      }
    });
  }, []);

  // 編集モード・ダイアログ・設定・サイズ合わせのメニューの間は、貼り付けた窓を隠してもらう（検索では隠さない）
  const dockBlocked = mode === 'edit' || dialogTileId !== null || settingsOpen || match !== null;
  const sentBlocked = useRef<boolean | null>(null);
  const loaded = config !== null;
  useEffect(() => {
    if (!loaded || sentBlocked.current === dockBlocked) return;
    sentBlocked.current = dockBlocked;
    api.setDockBlocked(dockBlocked);
  }, [loaded, dockBlocked]);

  // メッセージ: 見えている間に MIN_SHOW_MS 経ったら次へ
  useEffect(() => {
    const now = Date.now();
    const next = tickStatus(status, now, panelVisible);
    if (next !== status) {
      setStatus(next);
      return;
    }
    if (!status.current || status.queue.length === 0 || status.shownAt === null) return;
    const t = setTimeout(
      () => setStatus((s) => tickStatus(s, Date.now(), visibleRef.current)),
      Math.max(0, status.shownAt + MIN_SHOW_MS - now),
    );
    return () => clearTimeout(t);
  }, [status, panelVisible]);

  // CPU・メモリ: 2 秒ごと。最小化中は止める
  useEffect(() => {
    if (!panelVisible) return;
    let alive = true;
    const load = () =>
      api.getStats().then(
        (s) => alive && setStats(s),
        () => undefined,
      );
    void load();
    const t = setInterval(load, STATS_INTERVAL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [panelVisible]);

  const infoOf = useTileInfos(config?.tiles.map((t) => t.target) ?? []);

  /** 絞り込みに当てはまるか（編集モードでは絞り込まない） */
  const matches = (t: Tile) =>
    mode === 'edit' || (inCategory(t, category, infoOf(t.target)?.isDir ?? null) && matchesQuery(t, query));

  const activate = async (tile: Tile) => {
    if (!tile.target) return;
    const res = await api.launch(tile.id);
    if (res.ok) say(info(`${tile.label || 'グリッド'}を起動しました`));
    else say(fail(launchFailMessage(res.error)));
  };

  /** 登録ダイアログを閉じる。作ったばかりで未登録のグリッドなら消す */
  const closeDialog = () => {
    const id = dialogTileId;
    setDialogTileId(null);
    if (id && id === pendingNewId && config) {
      setPendingNewId(null);
      setSelectedId((s) => (s === id ? null : s));
      void commit({ ...config, tiles: config.tiles.filter((t) => t.id !== id) });
    }
  };

  // キー操作は描画直後に来ることがあるので、常に最新の状態を見る
  const live = useRef({ mode, dialogTileId, match, settingsOpen, query, closeDialog });
  live.current = { mode, dialogTileId, match, settingsOpen, query, closeDialog };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 日本語入力の変換中のキーは、パネルの操作にしない
      if (e.isComposing || e.keyCode === 229) return;
      const { mode, dialogTileId, match, settingsOpen, query, closeDialog } = live.current;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        if (dialogTileId || settingsOpen || mode === 'edit') return;
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (e.key !== 'Escape') return;
      const inSearch = document.activeElement === searchRef.current;
      if (dialogTileId) closeDialog();
      else if (settingsOpen) setSettingsOpen(false);
      else if (match) setMatch(null);
      else if (inSearch || query) {
        // 文字があれば消し、空なら検索欄から抜ける
        if (query) setQuery('');
        else searchRef.current?.blur();
      } else if (mode === 'edit') setSelectedId(null);
      // 通常モードでほかに何もなければ何もしない（パネルは常に表示する）
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    // パネル以外の場所にファイルを落としても、画面がそのファイルに移動しないようにする
    const stop = (e: DragEvent) => e.preventDefault();
    window.addEventListener('dragover', stop);
    window.addEventListener('drop', stop);
    return () => {
      window.removeEventListener('dragover', stop);
      window.removeEventListener('drop', stop);
    };
  }, []);

  if (!config) return <div class="app" />;

  const dimmed = new Set(config.tiles.filter((t) => !matches(t)).map((t) => t.id));
  const count = config.tiles.length - dimmed.size;

  /** 新しいグリッドを置いて登録ダイアログを開く（登録をキャンセルしたら消える） */
  const startNewTile = (rect: Rect) => {
    const tile: Tile = { id: newId(), ...rect, label: NEW_TILE_LABEL, trigger: 'double', hotkey: null, target: null };
    void commit({ ...config, tiles: [...config.tiles, tile] });
    setSelectedId(tile.id);
    setPendingNewId(tile.id);
    setDialogTileId(tile.id);
  };

  const addTile = () => {
    const rect = findAddSpot(config.tiles);
    if (!rect) {
      say(fail(NO_SPACE));
      return;
    }
    setSettingsOpen(false);
    startNewTile(rect);
  };

  const searchEnter = () => {
    const hit = firstMatch(config.tiles, (t) => t.target !== null && matches(t));
    if (hit) void activate(hit);
  };

  const changeRect = (id: string, rect: Rect) => {
    // 貼り付けるアプリの最小の大きさより小さくはできない（はみ出すので）。
    // すでに最小より小さいグリッド（入りきりません）でも、動かす・大きくするのはかまわない
    const cur = config.tiles.find((t) => t.id === id);
    const min = cur?.dock?.min;
    if (cur && min) {
      const need = minUnits({ width: min.width / zoom, height: min.height / zoom }, gridUnits(config.settings.panelSize, config.settings.panelHeight));
      if ((rect.w < need.w && rect.w < cur.w) || (rect.h < need.h && rect.h < cur.h)) {
        say(fail('アプリの最小の大きさより小さくできません'));
        return;
      }
    }
    void commit({ ...config, tiles: config.tiles.map((t) => (t.id === id ? { ...t, ...rect } : t)) });
  };

  const select = (id: string | null) => {
    if (match?.kind === 'pick-ref') {
      if (id && id !== selectedId) setMatch({ kind: 'pick-mode', refId: id });
      return;
    }
    if (match) setMatch(null);
    setSelectedId(id);
  };

  const applyMatch = (m: MatchMode) => {
    const target = config.tiles.find((t) => t.id === selectedId);
    const ref = match?.kind === 'pick-mode' ? config.tiles.find((t) => t.id === match.refId) : undefined;
    setMatch(null);
    if (!target || !ref) return;
    const r = matchSize(target, ref, m, config.tiles);
    if (r.ok) changeRect(target.id, r.rect);
    else say(fail(MATCH_FAIL[r.reason]));
  };

  const quickSize = (id: string, size: QuickSize) => {
    const tile = config.tiles.find((t) => t.id === id);
    if (!tile) return;
    const r = applyQuickSize(tile, size, config.tiles);
    if (r.ok) changeRect(id, r.rect);
    else say(fail(QUICK_FAIL[r.reason]));
  };

  const deleteSelected = () => {
    if (!selectedId) return;
    void commit({ ...config, tiles: config.tiles.filter((t) => t.id !== selectedId) });
    setSelectedId(null);
  };

  const dropFiles = (files: File[], at: Point) => {
    let tiles = config.tiles;
    for (const [i, file] of files.entries()) {
      const path = api.getPathForFile(file);
      if (!path) continue;
      const rect = findFreeSpot(DROP_TILE_SIZE, DROP_TILE_SIZE, tiles, i === 0 ? at : undefined);
      if (!rect) {
        say(fail('空きがないためグリッドを追加できません'));
        break;
      }
      const tile: Tile = { id: newId(), ...rect, label: labelFromPath(path), trigger: 'double', hotkey: null, target: { kind: 'path', path } };
      tiles = [...tiles, tile];
    }
    if (tiles !== config.tiles) void commit({ ...config, tiles });
  };

  const dialogTile = config.tiles.find((t) => t.id === dialogTileId) ?? null;

  const changeSettings = async (patch: Partial<Settings>) => {
    const st = await commit({ ...config, settings: { ...config.settings, ...patch } });
    if (patch.panelHotkey && st && !st.panel) say(fail(hotkeyFailMessage(patch.panelHotkey)));
  };

  const exportConfig = async () => {
    try {
      if (await api.exportConfig()) say(info('書き出しました'));
    } catch {
      say(fail('書き出せませんでした'));
    }
  };

  const importConfig = async () => {
    let r;
    try {
      r = await api.importConfig();
    } catch {
      say(fail('読み込めませんでした'));
      return;
    }
    if (!r) return; // ファイルを選ばなかった
    if (!r.ok) {
      say(fail(`読み込めませんでした: ${r.error}`));
      return;
    }
    setSelectedId(null);
    setMatch(null);
    setPendingNewId(null);
    const st = await commit(r.config);
    say(info(r.dropped ? `読み込みました（${r.dropped}件の不正なグリッドを除外）` : '読み込みました'), ...(st ? hotkeyFailures(r.config, st) : []));
  };

  const saveTile = async (next: Tile) => {
    setDialogTileId(null);
    if (next.id === pendingNewId) setPendingNewId(null);
    const st = await commit({ ...config, tiles: config.tiles.map((t) => (t.id === next.id ? next : t)) });
    if (next.hotkey && st?.failedTileIds.includes(next.id)) say(fail(hotkeyFailMessage(next.hotkey)));
  };

  return (
    <div class={`app${gesture ? ' app--gesture' : ''}`}>
      <Header
        mode={mode}
        alwaysOnTop={config.settings.alwaysOnTop}
        query={query}
        category={category}
        count={count}
        hasSelection={!!selectedId}
        searchRef={searchRef}
        onQuery={setQuery}
        onSearchEnter={searchEnter}
        onCategory={setCategory}
        onToggleEdit={() => changeMode(mode === 'edit' ? 'normal' : 'edit')}
        onAdd={addTile}
        onTogglePin={() => void changeSettings({ alwaysOnTop: !config.settings.alwaysOnTop })}
        onSettings={() => {
          setDialogTileId(null);
          setSettingsOpen(true);
        }}
        onMinimize={() => api.minimize()}
        onClose={() => api.close()}
        onMatch={() => setMatch({ kind: 'pick-ref' })}
        onDelete={deleteSelected}
      />
      <main class="grid-area" style={{ padding: `${GRID_PAD}px` }}>
        <Panel
          tiles={config.tiles}
          mode={mode}
          selectedId={selectedId}
          dimmed={dimmed}
          onQuickSize={quickSize}
          onActivate={activate}
          onSelect={select}
          onCreate={startNewTile}
          onChangeRect={changeRect}
          onOpenDialog={(id) => {
            setSelectedId(id);
            setDialogTileId(id);
          }}
          onGestureChange={setGesture}
          onDropFiles={dropFiles}
          dockStates={dockStates}
        />
        {match?.kind === 'pick-ref' && (
          <div class="match-hint" data-testid="match-hint">
            基準にするグリッドをクリック（Esc で取り消し）
          </div>
        )}
        {match?.kind === 'pick-mode' && (
          <div class="match-menu" role="menu" aria-label="サイズの合わせ方">
            <button type="button" data-testid="match-mode-both" onClick={() => applyMatch('both')}>
              幅と高さ
            </button>
            <button type="button" data-testid="match-mode-width" onClick={() => applyMatch('width')}>
              幅だけ
            </button>
            <button type="button" data-testid="match-mode-height" onClick={() => applyMatch('height')}>
              高さだけ
            </button>
          </div>
        )}
      </main>
      <StatusBar stats={stats} message={status.current} panelHotkey={config.settings.panelHotkey} />
      {dialogTile && (
        <TileDialog
          key={dialogTile.id}
          tile={dialogTile}
          isNew={dialogTile.id === pendingNewId}
          takenHotkeys={[
            config.settings.panelHotkey,
            ...config.tiles.flatMap((t) => (t.id !== dialogTile.id && t.hotkey ? [t.hotkey] : [])),
          ]}
          onCancel={closeDialog}
          onSave={saveTile}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          config={config}
          onChange={(patch) => void changeSettings(patch)}
          onExport={() => void exportConfig()}
          onImport={() => void importConfig()}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
