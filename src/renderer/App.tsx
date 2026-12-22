import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { findFreeSpot, matchSize, type MatchMode } from '../shared/layout';
import { FOOTER_H, GRID_PAD, HEADER_H, type Config, type HotkeyStatus, type Point, type Rect, type Settings, type Tile } from '../shared/types';
import { api } from './api';
import { labelFromPath, NEW_TILE_LABEL } from './labels';
import { hotkeyFailMessage, launchFailMessage } from './messages';
import { Panel, type Mode } from './Panel';
import { SettingsDialog } from './SettingsDialog';
import { Sym } from './Sym';
import { TileDialog } from './TileDialog';
import { Toast } from './Toast';
import { Toolbar } from './Toolbar';

const DROP_TILE_SIZE = 6;

type MatchStage = null | { kind: 'pick-ref' } | { kind: 'pick-mode'; refId: string };

const MATCH_FAIL = {
  overlap: 'ほかのグリッドと重なるため、サイズを合わせられません',
  'out-of-bounds': 'パネルからはみ出すため、サイズを合わせられません',
} as const;

/** 登録できなかったホットキーの知らせ */
function hotkeyFailures(config: Config, status: HotkeyStatus): string[] {
  const msgs: string[] = [];
  if (!status.panel) msgs.push(hotkeyFailMessage(config.settings.panelHotkey));
  for (const id of status.failedTileIds) {
    const hk = config.tiles.find((t) => t.id === id)?.hotkey;
    if (hk) msgs.push(hotkeyFailMessage(hk));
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
  const [messages, setMessages] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialogTileId, setDialogTileId] = useState<string | null>(null);
  const [gesture, setGesture] = useState(false);
  const [match, setMatch] = useState<MatchStage>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [panelVisible, setPanelVisible] = useState(false);

  const toast = useCallback((...msgs: string[]) => setMessages((m) => [...m, ...msgs]), []);

  const changeMode = useCallback((m: Mode) => {
    setMode((cur) => {
      return m;
    });
    if (m === 'normal') {
      setSelectedId(null);
      setMatch(null);
    }
  }, []);

  /** 状態を更新して保存する。保存結果（ホットキーの登録状況）を返す。 */
  const commit = useCallback(
    async (next: Config) => {
      setConfig(next);
      try {
        return await api.saveConfig(next);
      } catch {
        toast('設定を保存できませんでした');
        return null;
      }
    },
    [toast],
  );

  useEffect(() => {
    api.getState().then(({ config, notice, hotkeyStatus, visible }) => {
      setConfig(config);
      setPanelVisible(visible);
      const msgs = [...(notice ? [notice] : []), ...hotkeyFailures(config, hotkeyStatus)];
      if (msgs.length) toast(...msgs);
    });
    return api.onEvent((e) => {
      if (e.type === 'shown') setPanelVisible(true);
      if (e.type === 'hidden') setPanelVisible(false);
      if (e.type === 'enter-edit') changeMode('edit');
      if (e.type === 'open-settings') {
        setDialogTileId(null);
        setSettingsOpen(true);
      }
    });
  }, []);

  // キー操作は描画直後に来ることがあるので、常に最新の状態を見る
  const live = useRef({ mode, dialogTileId, match, settingsOpen });
  live.current = { mode, dialogTileId, match, settingsOpen };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // 日本語入力の変換を取り消す Esc は、ダイアログやパネルを閉じる操作にしない
      if (e.isComposing || e.keyCode === 229) return;
      const { mode, dialogTileId, match, settingsOpen } = live.current;
      if (dialogTileId) setDialogTileId(null);
      else if (settingsOpen) setSettingsOpen(false);
      else if (match) setMatch(null);
      // 通常モードの Esc では何もしない（パネルは常に表示する）
      else if (mode === 'edit') setSelectedId(null);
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

  if (!config) return <div class="panel" data-testid="panel" />;

  const activate = async (tile: Tile) => {
    if (!tile.target) return;
    const res = await api.launch(tile.id);
    if (!res.ok) toast(launchFailMessage(res.error));
  };

  const createTile = (rect: Rect) => {
    const tile: Tile = { id: newId(), ...rect, label: NEW_TILE_LABEL, trigger: 'double', hotkey: null, target: null };
    void commit({ ...config, tiles: [...config.tiles, tile] });
    setSelectedId(tile.id);
    setDialogTileId(tile.id);
  };

  const changeRect = (id: string, rect: Rect) => {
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

  const applyMatch = (mode: MatchMode) => {
    const target = config.tiles.find((t) => t.id === selectedId);
    const ref = match?.kind === 'pick-mode' ? config.tiles.find((t) => t.id === match.refId) : undefined;
    setMatch(null);
    if (!target || !ref) return;
    const r = matchSize(target, ref, mode, config.tiles);
    if (r.ok) changeRect(target.id, r.rect);
    else toast(MATCH_FAIL[r.reason]);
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
        toast('空きがないためグリッドを追加できません');
        break;
      }
      const tile: Tile = { id: newId(), ...rect, label: labelFromPath(path), trigger: 'double', hotkey: null, target: { kind: 'path', path } };
      tiles = [...tiles, tile];
    }
    if (tiles !== config.tiles) void commit({ ...config, tiles });
  };

  const dialogTile = config.tiles.find((t) => t.id === dialogTileId) ?? null;

  const changeSettings = async (patch: Partial<Settings>) => {
    const status = await commit({ ...config, settings: { ...config.settings, ...patch } });
    if (patch.panelHotkey && status && !status.panel) toast(hotkeyFailMessage(patch.panelHotkey));
  };

  const exportConfig = async () => {
    try {
      if (await api.exportConfig()) toast('書き出しました');
    } catch {
      toast('書き出せませんでした');
    }
  };

  const importConfig = async () => {
    let r;
    try {
      r = await api.importConfig();
    } catch {
      toast('読み込めませんでした');
      return;
    }
    if (!r) return; // ファイルを選ばなかった
    if (!r.ok) {
      toast(`読み込めませんでした: ${r.error}`);
      return;
    }
    setSelectedId(null);
    setMatch(null);
    const status = await commit(r.config);
    toast(r.dropped ? `読み込みました（${r.dropped}件の不正なグリッドを除外）` : '読み込みました', ...(status ? hotkeyFailures(r.config, status) : []));
  };

  const saveTile = async (next: Tile) => {
    setDialogTileId(null);
    const status = await commit({ ...config, tiles: config.tiles.map((t) => (t.id === next.id ? next : t)) });
    if (next.hotkey && status?.failedTileIds.includes(next.id)) toast(hotkeyFailMessage(next.hotkey));
  };

  return (
    <div class={`app${gesture ? ' app--gesture' : ''}`}>
      <header class="header" style={{ height: `${HEADER_H}px`, padding: '24px 24px 0' }}>
        <div class="brand" data-testid="brand">
          <div class="brand-mark">
            <Sym name="apps" size={22} />
          </div>
          <div>
            <div class="brand-name">MY PANEL</div>
            <div class="brand-sub">デスクトップランチャー</div>
          </div>
        </div>
      </header>
      <main class="grid-area" style={{ padding: `${GRID_PAD}px` }}>
      <Panel
        tiles={config.tiles}
        mode={mode}
        selectedId={selectedId}
        onActivate={activate}
        onSelect={select}
        onCreate={createTile}
        onChangeRect={changeRect}
        onOpenDialog={(id) => {
          setSelectedId(id);
          setDialogTileId(id);
        }}
        onGestureChange={setGesture}
        onDropFiles={dropFiles}
      />
      </main>
      <footer class="statusbar" style={{ height: `${FOOTER_H}px` }} />
      {mode === 'normal' ? (
        <button type="button" class="edit-toggle" data-testid="edit-toggle" title="編集モード" onClick={() => changeMode('edit')}>
          ✎
        </button>
      ) : (
        <Toolbar
          hasSelection={!!selectedId}
          onDone={() => changeMode('normal')}
          onMatch={() => setMatch({ kind: 'pick-ref' })}
          onDelete={deleteSelected}
          onSettings={() => setSettingsOpen(true)}
        />
      )}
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
      {dialogTile && (
        <TileDialog
          key={dialogTile.id}
          tile={dialogTile}
          takenHotkeys={[
            config.settings.panelHotkey,
            ...config.tiles.flatMap((t) => (t.id !== dialogTile.id && t.hotkey ? [t.hotkey] : [])),
          ]}
          onCancel={() => setDialogTileId(null)}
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
      <Toast messages={messages} active={panelVisible} onDone={() => setMessages([])} />
    </div>
  );
}
