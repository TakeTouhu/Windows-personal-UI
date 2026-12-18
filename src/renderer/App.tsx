import { useCallback, useEffect, useState } from 'preact/hooks';
import type { Config, Rect, Tile } from '../shared/types';
import { api } from './api';
import { hotkeyFailMessage, launchFailMessage } from './messages';
import { Panel, type Mode } from './Panel';
import { TileDialog } from './TileDialog';
import { Toast } from './Toast';
import { Toolbar } from './Toolbar';

export const NEW_TILE_LABEL = '新しいグリッド';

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

  const toast = useCallback((...msgs: string[]) => setMessages((m) => [...m, ...msgs]), []);

  const changeMode = useCallback((m: Mode) => {
    setMode((cur) => {
      if (cur !== m) api.setEditing(m === 'edit');
      return m;
    });
    if (m === 'normal') setSelectedId(null);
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
    api.getState().then(({ config, notice, hotkeyStatus }) => {
      setConfig(config);
      const msgs: string[] = [];
      if (notice) msgs.push(notice);
      if (!hotkeyStatus.panel) msgs.push(hotkeyFailMessage(config.settings.panelHotkey));
      for (const id of hotkeyStatus.failedTileIds) {
        const hk = config.tiles.find((t) => t.id === id)?.hotkey;
        if (hk) msgs.push(hotkeyFailMessage(hk));
      }
      if (msgs.length) toast(...msgs);
    });
    return api.onEvent((e) => {
      if (e.type === 'enter-edit') changeMode('edit');
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (dialogTileId) setDialogTileId(null);
      else if (mode === 'normal') api.hidePanel();
      else setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, dialogTileId]);

  if (!config) return <div class="panel" data-testid="panel" />;

  const activate = async (tile: Tile) => {
    if (!tile.target) return;
    const res = await api.launch(tile.id);
    if (!res.ok) toast(launchFailMessage(res.error));
    else if (config.settings.hideAfterLaunch) api.hidePanel();
  };

  const createTile = (rect: Rect) => {
    const tile: Tile = { id: newId(), ...rect, label: NEW_TILE_LABEL, color: 'slate', trigger: 'double', hotkey: null, target: null };
    void commit({ ...config, tiles: [...config.tiles, tile] });
    setSelectedId(tile.id);
    setDialogTileId(tile.id);
  };

  const changeRect = (id: string, rect: Rect) => {
    void commit({ ...config, tiles: config.tiles.map((t) => (t.id === id ? { ...t, ...rect } : t)) });
  };

  const dialogTile = config.tiles.find((t) => t.id === dialogTileId) ?? null;

  return (
    <div class={`app${gesture ? ' app--gesture' : ''}`}>
      <Panel
        tiles={config.tiles}
        mode={mode}
        selectedId={selectedId}
        onActivate={activate}
        onSelect={setSelectedId}
        onCreate={createTile}
        onChangeRect={changeRect}
        onOpenDialog={(id) => {
          setSelectedId(id);
          setDialogTileId(id);
        }}
        onGestureChange={setGesture}
      />
      {mode === 'normal' ? (
        <button type="button" class="edit-toggle" data-testid="edit-toggle" title="編集モード" onClick={() => changeMode('edit')}>
          ✎
        </button>
      ) : (
        <Toolbar onDone={() => changeMode('normal')} />
      )}
      {dialogTile && <TileDialog tile={dialogTile} onClose={() => setDialogTileId(null)} />}
      <Toast messages={messages} onDone={() => setMessages([])} />
    </div>
  );
}
