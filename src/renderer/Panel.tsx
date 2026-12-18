import { GRID, type Tile } from '../shared/types';
import { TileView } from './TileView';

export type Mode = 'normal' | 'edit';

interface Props {
  tiles: Tile[];
  mode: Mode;
  onActivate(tile: Tile): void;
}

export const pct = (v: number) => `${(v / GRID) * 100}%`;

export function Panel({ tiles, mode, onActivate }: Props) {
  return (
    <div class={`panel panel--${mode}`} data-testid="panel">
      {tiles.map((t) => (
        <div
          key={t.id}
          class="tile"
          data-testid="tile"
          data-tile-id={t.id}
          style={{ left: pct(t.x), top: pct(t.y), width: pct(t.w), height: pct(t.h) }}
          onClick={(e) => {
            if (mode === 'normal' && t.trigger === 'single' && e.detail <= 1) onActivate(t);
          }}
          onDblClick={() => {
            if (mode === 'normal' && t.trigger === 'double') onActivate(t);
          }}
        >
          <TileView tile={t} />
        </div>
      ))}
    </div>
  );
}
