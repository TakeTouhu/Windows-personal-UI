import { gridUnits } from '../shared/dockGeometry';
import { growToFit, minUnits } from '../shared/layout';
import { displayOf, type Config } from '../shared/types';

/**
 * 「パネル上に表示」のグリッドを、アプリの最小の大きさ（dock.min、DIP）が入るまで広げる。
 * panel はパネルの大きさ（CSS px）、zoom はパネルの縮小率（CSS px = DIP ÷ zoom）。
 * 広げる場所がなければそのまま（パネルの上では「入りきりません」）。小さくはしない。
 */
export function fitDockTiles(config: Config, panel: { width: number; height: number }, zoom: number): { config: Config; changed: boolean } {
  const u = gridUnits(panel.width, panel.height);
  let tiles = config.tiles;
  let changed = false;
  for (const t of config.tiles) {
    const min = displayOf(t) === 'dock' ? t.dock?.min : undefined;
    if (!min) continue;
    const need = minUnits({ width: min.width / zoom, height: min.height / zoom }, u);
    const cur = tiles.find((x) => x.id === t.id)!;
    if (cur.w >= need.w && cur.h >= need.h) continue;
    const r = growToFit(tiles, t.id, need.w, need.h);
    if (!r) continue;
    tiles = tiles.map((x) => (x.id === t.id ? { ...x, ...r } : x));
    changed = true;
  }
  return { config: changed ? { ...config, tiles } : config, changed };
}
