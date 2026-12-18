import type { Tile } from '../shared/types';

interface Props {
  tile: Tile;
  onClose(): void;
}

/** グリッドの登録ダイアログ（中身は Task 11 で作る） */
export function TileDialog({ tile, onClose }: Props) {
  return (
    <div class="dialog-backdrop">
      <div class="dialog" data-testid="tile-dialog" role="dialog" aria-label="グリッドの登録">
        <div class="dialog-title">{tile.label || 'グリッド'}</div>
        <div class="dialog-actions">
          <button type="button" data-testid="dialog-cancel" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
