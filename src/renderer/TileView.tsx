import { findPreset } from '../shared/presets';
import { fallbackSymbol, formatHotkey, subtitle, tileKind, tileLayout, type TargetInfo, type TileKind } from '../shared/tileInfo';
import type { Tile } from '../shared/types';
import { Sym } from './Sym';
import { useTileInfo } from './tileInfoCache';

/** アイコンが取れないときの記号。Windows の機能はプリセットごとの記号、ほかは種類の記号 */
function symbolFor(tile: Tile, kind: TileKind | null): string {
  if (!tile.target) return 'add';
  if (tile.target.kind === 'system') {
    const p = findPreset(tile.target.presetId);
    if (p) return p.symbol;
  }
  return kind ? fallbackSymbol(kind) : 'apps';
}

function Icon({ tile, kind, info }: { tile: Tile; kind: TileKind | null; info: TargetInfo | null }) {
  return (
    <div class="tile-icon" data-testid="tile-icon" aria-hidden="true">
      {info?.icon ? <img src={info.icon} alt="" draggable={false} /> : <Sym name={symbolFor(tile, kind)} class="tile-glyph" />}
    </div>
  );
}

/** グリッドの中身。大きさ（目盛り）で並べ方を変える: icon / compact / normal / wide / large */
export function TileView({ tile }: { tile: Tile }) {
  const info = useTileInfo(tile.target);
  const kind = tile.target ? tileKind(tile.target, info?.isDir ?? null) : null;
  const layout = tileLayout(tile.w, tile.h);
  const name = tile.label || (tile.target ? '' : '未設定');
  const empty = !tile.target;

  const icon = <Icon tile={tile} kind={kind} info={info} />;
  const kindLabel = kind && (
    <span class="tile-kind" data-testid="tile-kind">
      {kind}
    </span>
  );
  const label = (
    <div class="tile-label" data-testid="tile-label">
      {name}
    </div>
  );
  const sub = (s: string) => (
    <div class="tile-sub" data-testid="tile-sub" title={s}>
      {s}
    </div>
  );

  const cls = `tile-body tile-body--${layout}${empty ? ' tile--empty' : ''}`;

  if (layout === 'icon') {
    return (
      <div class={cls} title={name}>
        {icon}
      </div>
    );
  }
  if (layout === 'compact') {
    return (
      <div class={cls} title={name}>
        {icon}
        {label}
      </div>
    );
  }
  if (layout === 'wide') {
    return (
      <div class={cls}>
        {icon}
        <div class="tile-text">
          {label}
          {sub(subtitle(tile, info))}
        </div>
        <div class="tile-side">
          {kindLabel}
          {!empty && <Sym name="arrow_forward" size={18} class="tile-arrow" />}
        </div>
      </div>
    );
  }
  if (layout === 'large') {
    // 大きいタイルは下の行にホットキーを出すので、補足にはホットキーを重ねない
    return (
      <div class={cls}>
        <div class="tile-top">
          {icon}
          {kindLabel}
        </div>
        <div class="tile-text">
          {label}
          {sub(subtitle({ ...tile, hotkey: null }, info))}
        </div>
        {!empty && (
          <div class="tile-foot">
            {tile.hotkey ? (
              <span class="tile-hotkey" data-testid="tile-hotkey">
                {formatHotkey(tile.hotkey)}
              </span>
            ) : (
              <span class="tile-trigger">{tile.trigger === 'single' ? 'クリックで起動' : 'ダブルクリックで起動'}</span>
            )}
            <Sym name="arrow_outward" size={18} class="tile-arrow" />
          </div>
        )}
      </div>
    );
  }
  return (
    <div class={cls}>
      <div class="tile-top">
        {icon}
        {kindLabel}
      </div>
      <div class="tile-text">
        {label}
        {sub(subtitle(tile, info))}
      </div>
    </div>
  );
}
