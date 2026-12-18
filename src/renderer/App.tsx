import { useCallback, useEffect, useState } from 'preact/hooks';
import type { Config, Tile } from '../shared/types';
import { api } from './api';
import { hotkeyFailMessage, launchFailMessage } from './messages';
import { Panel, type Mode } from './Panel';
import { Toast } from './Toast';
import { Toolbar } from './Toolbar';

export function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [mode, setMode] = useState<Mode>('normal');
  const [messages, setMessages] = useState<string[]>([]);

  const toast = useCallback((...msgs: string[]) => setMessages((m) => [...m, ...msgs]), []);

  const changeMode = useCallback((m: Mode) => {
    setMode((cur) => {
      if (cur !== m) api.setEditing(m === 'edit');
      return m;
    });
  }, []);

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
      if (mode === 'normal') api.hidePanel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);

  const activate = async (tile: Tile) => {
    if (!tile.target || !config) return;
    const res = await api.launch(tile.id);
    if (!res.ok) toast(launchFailMessage(res.error));
    else if (config.settings.hideAfterLaunch) api.hidePanel();
  };

  if (!config) return <div class="panel" data-testid="panel" />;

  return (
    <div class="app">
      <Panel tiles={config.tiles} mode={mode} onActivate={activate} />
      {mode === 'normal' ? (
        <button type="button" class="edit-toggle" data-testid="edit-toggle" title="編集モード" onClick={() => changeMode('edit')}>
          ✎
        </button>
      ) : (
        <Toolbar onDone={() => changeMode('normal')} />
      )}
      <Toast messages={messages} onDone={() => setMessages([])} />
    </div>
  );
}
