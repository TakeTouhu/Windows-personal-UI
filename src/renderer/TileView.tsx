import { useEffect, useState } from 'preact/hooks';
import { findPreset } from '../shared/presets';
import type { TargetInfo } from '../shared/tileInfo';
import type { Target, Tile } from '../shared/types';
import { api } from './api';

const iconCache = new Map<string, Promise<string | null>>();

function loadIcon(target: Target): Promise<string | null> {
  const key = JSON.stringify(target);
  let p = iconCache.get(key);
  if (!p) {
    p = api
      .getTileInfo(target)
      .then((i: TargetInfo) => i.icon)
      .catch(() => null);
    iconCache.set(key, p);
  }
  return p;
}

function useIcon(target: Target | null): string | null {
  const [icon, setIcon] = useState<string | null>(null);
  useEffect(() => {
    setIcon(null);
    if (!target) return;
    let alive = true;
    loadIcon(target).then((i) => alive && setIcon(i));
    return () => {
      alive = false;
    };
  }, [target && JSON.stringify(target)]);
  return icon;
}

export function TileView({ tile }: { tile: Tile }) {
  const icon = useIcon(tile.target);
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
