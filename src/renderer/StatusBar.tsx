import { formatStats, type SystemStats } from '../shared/stats';
import { formatHotkey } from '../shared/tileInfo';
import { FOOTER_H } from '../shared/types';
import type { StatusMsg } from './statusQueue';
import { Sym } from './Sym';

interface Props {
  stats: SystemStats | null;
  message: StatusMsg | null;
  panelHotkey: string;
}

/** 下の帯: 左に CPU・メモリ、右にメッセージ（なければ案内）とパネル用ホットキー */
export function StatusBar({ stats, message, panelHotkey }: Props) {
  return (
    <footer class="statusbar" style={{ height: `${FOOTER_H}px` }}>
      <Sym name="memory" size={18} class="stats-icon" />
      <span class="stats" data-testid="stats">
        {stats ? formatStats(stats) : 'CPU --% · RAM -- / -- GB'}
      </span>
      <span class="status-spacer" />
      {message ? (
        <span class="status-msg" data-testid="toast" data-error={message.error ? 'true' : 'false'} role="status" title={message.text}>
          {message.text}
        </span>
      ) : (
        <span class="status-hint" data-testid="status-hint">
          グリッドをダブルクリックで起動
        </span>
      )}
      <kbd class="kbd kbd--hotkey" data-testid="panel-hotkey">
        {formatHotkey(panelHotkey)}
      </kbd>
    </footer>
  );
}
