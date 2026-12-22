import { findPreset } from '../shared/presets';
import type { Tile } from '../shared/types';
import { useTileInfo } from './tileInfoCache';

export function TileView({ tile }: { tile: Tile }) {
  const icon = useTileInfo(tile.target)?.icon ?? null;
  const preset = tile.target?.kind === 'system' ? findPreset(tile.target.presetId) : undefined;
  const letter = (tile.label.trim() || '?').slice(0, 1);
  return (
    <div class={`tile-body${tile.target ? '' : ' tile--empty'}`}>
      <div class="tile-icon" aria-hidden="true">
        {icon ? <img src={icon} alt="" /> : preset ? <span class="tile-glyph sym" aria-hidden="true">{preset.symbol}</span> : <span class="tile-letter">{letter}</span>}
      </div>
      <div class="tile-label" data-testid="tile-label">
        {tile.label || (tile.target ? '' : '未設定')}
      </div>
    </div>
  );
}
