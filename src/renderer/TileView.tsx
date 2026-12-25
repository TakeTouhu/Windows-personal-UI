import { findPreset } from '../shared/presets';
import { fallbackSymbol, formatHotkey, subtitle, tileKind, tileLayout, type TargetInfo, type TileKind } from '../shared/tileInfo';
import { displayOf, type DockState, type Tile } from '../shared/types';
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

const DOCK_STATUS: Partial<Record<DockState, string>> = {
  starting: '起動しています…',
  closed: '閉じられています',
  missing: '窓が見つかりません',
  failed: '表示できませんでした',
  taken: 'この窓は別のグリッドに表示中です',
  nospace: '入りきりません',
};
/** 状態の下に出す、どうすればよいか */
const DOCK_NOTE: Partial<Record<DockState, string>> = {
  nospace: 'パネルを広げるか、まわりを空けてください',
};
/** 「開く」で開き直せる状態 */
const CAN_OPEN: ReadonlySet<DockState | undefined> = new Set<DockState | undefined>(['closed', 'missing', 'failed', 'taken']);

/** パネル上に表示するグリッド。ふだんはアプリの窓の下に隠れ、窓がないときだけ状態と「開く」が見える */
function DockPlaceholder({ tile, icon, name, state, onOpen }: { tile: Tile; icon: preact.JSX.Element; name: string; state?: DockState; onOpen?(): void }) {
  const status = state ? DOCK_STATUS[state] : undefined;
  const note = state ? DOCK_NOTE[state] : undefined;
  return (
    <div class={`tile-body tile-body--dock tile-body--${tileLayout(tile.w, tile.h)}`} data-testid="dock-placeholder" data-state={state ?? ''} title={name}>
      {icon}
      <div class="tile-text">
        <div class="tile-label" data-testid="tile-label">
          {name}
        </div>
        {status && (
          <div class="tile-sub" data-testid="dock-status">
            {status}
          </div>
        )}
        {note && (
          <div class="tile-sub dock-note" data-testid="dock-note">
            {note}
          </div>
        )}
      </div>
      {CAN_OPEN.has(state) && onOpen && (
        <button
          type="button"
          class="dock-open"
          data-testid="dock-open"
          data-no-gesture
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          onDblClick={(e) => e.stopPropagation()}
        >
          開く
        </button>
      )}
    </div>
  );
}

/** グリッドの中身。大きさ（目盛り）で並べ方を変える: icon / compact / normal / wide / large */
export function TileView({ tile, dockState, onOpenDock }: { tile: Tile; dockState?: DockState; onOpenDock?(): void }) {
  const info = useTileInfo(tile.target);
  const kind = tile.target ? tileKind(tile.target, info?.isDir ?? null) : null;
  const layout = tileLayout(tile.w, tile.h);
  const name = tile.label || (tile.target ? '' : '未設定');
  const empty = !tile.target;

  const icon = <Icon tile={tile} kind={kind} info={info} />;
  if (displayOf(tile) === 'dock') return <DockPlaceholder tile={tile} icon={icon} name={name} state={dockState} onOpen={onOpenDock} />;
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
