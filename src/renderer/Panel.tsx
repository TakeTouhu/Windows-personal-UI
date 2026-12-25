import { useRef, useState } from 'preact/hooks';
import {
  applyResize,
  quickSizeOf,
  canPlace,
  moveRect,
  rectFromPoints,
  snapMove,
  snapResize,
  type Guide,
  type ResizeEdges,
} from '../shared/layout';
import { tileLayout } from '../shared/tileInfo';
import { displayOf, GRID_H, GRID_W, MIN_TILE, QUICK_SIZES, SNAP_UNITS, type DockState, type Point, type QuickSize, type Rect, type Tile } from '../shared/types';
import { TileView } from './TileView';

export type Mode = 'normal' | 'edit';

interface Props {
  tiles: Tile[];
  mode: Mode;
  selectedId: string | null;
  onActivate(tile: Tile): void;
  onSelect(id: string | null): void;
  onCreate(rect: Rect): void;
  onChangeRect(id: string, rect: Rect): void;
  onOpenDialog(id: string): void;
  onGestureChange?(active: boolean): void;
  onDropFiles(files: File[], at: Point): void;
  /** 絞り込みで外れたタイル（薄く表示し、クリックしても起動しない） */
  dimmed?: ReadonlySet<string>;
  /** 選んだグリッドを 1×1 / 2×1 / 2×2 にする */
  onQuickSize?(id: string, size: QuickSize): void;
  /** パネル上に表示するグリッドの状態 */
  dockStates?: Readonly<Record<string, DockState>>;
}

export const pctX = (v: number) => `${(v / GRID_W) * 100}%`;
export const pctY = (v: number) => `${(v / GRID_H) * 100}%`;
const rectStyle = (r: Rect) => ({ left: pctX(r.x), top: pctY(r.y), width: pctX(r.w), height: pctY(r.h) });

const HANDLES: Array<[string, ResizeEdges]> = [
  ['n', { top: true }],
  ['s', { bottom: true }],
  ['e', { right: true }],
  ['w', { left: true }],
  ['ne', { top: true, right: true }],
  ['nw', { top: true, left: true }],
  ['se', { bottom: true, right: true }],
  ['sw', { bottom: true, left: true }],
];
const EDGES = new Map(HANDLES);

/** これ未満のポインタ移動はクリックとして扱う（px） */
const CLICK_SLOP = 3;

type Gesture = { pointerId: number; startPx: Point; moved: boolean } & (
  | { kind: 'create'; startUnits: Point }
  | { kind: 'move'; tileId: string; startRect: Rect }
  | { kind: 'resize'; tileId: string; startRect: Rect; edges: ResizeEdges }
);

interface Preview {
  rect: Rect;
  valid: boolean;
  guides: Guide[];
  tileId: string | null;
}

export function Panel(props: Props) {
  const { tiles, mode, selectedId } = props;
  const panelRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const previewRef = useRef<Preview | null>(null);

  const showPreview = (p: Preview | null) => {
    previewRef.current = p;
    setPreview(p);
  };

  /** 横と縦の 1 目盛り（px）。パネルの縦横比で目盛りも縦長・横長になる */
  const unitPx = () => {
    const box = panelRef.current!.getBoundingClientRect();
    return { ux: box.width / GRID_W, uy: box.height / GRID_H };
  };
  const toUnits = (e: { clientX: number; clientY: number }): Point => {
    const box = panelRef.current!.getBoundingClientRect();
    const { ux, uy } = unitPx();
    return { x: (e.clientX - box.left) / ux, y: (e.clientY - box.top) / uy };
  };

  const end = (commit: boolean) => {
    const g = gestureRef.current;
    const p = previewRef.current;
    gestureRef.current = null;
    showPreview(null);
    props.onGestureChange?.(false);
    if (!g) return;
    if (!g.moved) {
      if (g.kind === 'create') props.onSelect(null);
      else props.onSelect(g.tileId);
      return;
    }
    if (!commit || !p || !p.valid) return;
    if (g.kind === 'create') props.onCreate(p.rect);
    else props.onChangeRect(g.tileId, p.rect);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (mode !== 'edit' || e.button !== 0) return;
    const el = e.target as HTMLElement;
    // サイズ切り替えのボタンなどは、グリッドの移動や作成にしない
    if (el.closest('[data-no-gesture]')) return;
    const base = { pointerId: e.pointerId, startPx: { x: e.clientX, y: e.clientY }, moved: false };
    const handle = el.closest<HTMLElement>('[data-handle]');
    const tileEl = el.closest<HTMLElement>('[data-tile-id]');
    if (handle && tileEl) {
      const tile = tiles.find((t) => t.id === tileEl.dataset.tileId)!;
      gestureRef.current = { ...base, kind: 'resize', tileId: tile.id, startRect: tile, edges: EDGES.get(handle.dataset.handle!)! };
    } else if (tileEl) {
      const tile = tiles.find((t) => t.id === tileEl.dataset.tileId)!;
      gestureRef.current = { ...base, kind: 'move', tileId: tile.id, startRect: tile };
    } else {
      gestureRef.current = { ...base, kind: 'create', startUnits: toUnits(e) };
    }
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent) => {
    const g = gestureRef.current;
    if (!g) return;
    const dxPx = e.clientX - g.startPx.x;
    const dyPx = e.clientY - g.startPx.y;
    if (!g.moved) {
      if (Math.hypot(dxPx, dyPx) < CLICK_SLOP) return;
      g.moved = true;
      // クリック・ダブルクリックの対象が変わらないよう、ドラッグが始まってからポインタを捕まえる
      panelRef.current!.setPointerCapture(g.pointerId);
      props.onGestureChange?.(true);
    }
    if (g.kind === 'create') {
      const rect = rectFromPoints(g.startUnits, toUnits(e));
      const valid = rect.w >= MIN_TILE && rect.h >= MIN_TILE && canPlace(rect, tiles);
      showPreview({ rect, valid, guides: [], tileId: null });
      return;
    }
    const { ux, uy } = unitPx();
    const dx = Math.round(dxPx / ux);
    const dy = Math.round(dyPx / uy);
    const others = tiles.filter((t) => t.id !== g.tileId);
    const snapped =
      g.kind === 'move'
        ? snapMove(moveRect(g.startRect, dx, dy), others, SNAP_UNITS)
        : snapResize(applyResize(g.startRect, g.edges, dx, dy), g.edges, others, SNAP_UNITS);
    showPreview({ rect: snapped.rect, valid: canPlace(snapped.rect, tiles, g.tileId), guides: snapped.guides, tileId: g.tileId });
  };

  const onPointerUp = (e: PointerEvent) => {
    if (panelRef.current?.hasPointerCapture(e.pointerId)) panelRef.current.releasePointerCapture(e.pointerId);
    end(true);
  };

  return (
    <div
      ref={panelRef}
      class={`panel panel--${mode}`}
      data-testid="panel"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => end(false)}
      onLostPointerCapture={() => {
        if (gestureRef.current) end(true);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
      }}
      onDrop={(e) => {
        const files = [...(e.dataTransfer?.files ?? [])];
        if (files.length === 0) return;
        e.preventDefault();
        props.onDropFiles(files, toUnits(e));
      }}
    >
      {tiles.map((t) => {
        const selected = mode === 'edit' && t.id === selectedId;
        const dragging = preview?.tileId === t.id;
        const dim = mode === 'normal' && !!props.dimmed?.has(t.id);
        const docked = displayOf(t) === 'dock';
        return (
          <div
            key={t.id}
            class={`tile${dragging ? ' tile--dragging' : ''}${dim ? ' tile--dim' : ''}`}
            data-testid="tile"
            data-tile-id={t.id}
            data-selected={selected ? 'true' : undefined}
            data-dim={dim ? 'true' : undefined}
            data-layout={tileLayout(t.w, t.h)}
            style={rectStyle(t)}
            onClick={(e) => {
              if (mode === 'normal' && !dim && !docked && t.trigger === 'single' && e.detail <= 1) props.onActivate(t);
            }}
            onDblClick={() => {
              if (mode === 'normal') {
                // パネル上に表示するグリッドは、窓がないときの「開く」でだけ開く
                if (!dim && !docked && t.trigger === 'double') props.onActivate(t);
              } else {
                props.onOpenDialog(t.id);
              }
            }}
          >
            <TileView tile={t} dockState={props.dockStates?.[t.id]} onOpenDock={mode === 'normal' ? () => props.onActivate(t) : undefined} />
            {selected && !preview &&
              HANDLES.map(([name]) => <div key={name} class={`handle handle--${name}`} data-handle={name} data-testid={`handle-${name}`} />)}
            {selected && !preview && props.onQuickSize && (
              <div class="quick-sizes" data-no-gesture role="group" aria-label="大きさ" onDblClick={(e) => e.stopPropagation()}>
                {(Object.keys(QUICK_SIZES) as QuickSize[]).map((q) => (
                  <button
                    key={q}
                    type="button"
                    class="quick-size"
                    data-testid={`quick-${q}`}
                    aria-pressed={quickSizeOf(t) === q}
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onQuickSize!(t.id, q);
                    }}
                  >
                    {q.replace('x', '×')}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {preview && (
        <div class="ghost" data-testid="ghost" data-invalid={preview.valid ? 'false' : 'true'} style={rectStyle(preview.rect)} />
      )}
      {preview?.guides.map((g, i) => (
        <div
          key={i}
          class={`guide guide--${g.axis}`}
          data-testid="guide"
          style={g.axis === 'x' ? { left: pctX(g.pos) } : { top: pctY(g.pos) }}
        />
      ))}
    </div>
  );
}
