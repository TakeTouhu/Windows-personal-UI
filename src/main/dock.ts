import { dockability, type DockIdentity } from '../shared/dockable';
import { dockRect, overflows, placeForFrame } from '../shared/dockGeometry';
import { displayOf, type DockState, type LaunchResult, type Target, type Tile } from '../shared/types';
import type { Box } from '../shared/windowFit';
import { matchesIdentity, pickWindow } from './dockMatch';
import type { Hwnd, PxBox, WinApi, WinInfo } from './win/dockWindow';

/** 貼り付けた窓を確かめる間隔 */
export const DOCK_POLL_MS = 1000;
/** 起動したアプリの窓を待つ時間 */
export const DOCK_START_TIMEOUT_MS = 15000;

/** パネルのウィンドウの今の状態（位置は DIP） */
export interface PanelGeom {
  bounds: Box;
  zoom: number;
  minimized: boolean;
  alwaysOnTop: boolean;
}

/** docked.json に残す記録。異常終了の後に同じ窓を貼り直し、終了時に元の位置へ戻すため */
export interface DockRecord {
  tileId: string;
  hwnd: string;
  pid: number;
  /** 貼り付ける前の位置。新しく開いた窓は null（戻さない） */
  original: PxBox | null;
}

export interface DockDeps {
  win: WinApi;
  launch(target: Target): Promise<LaunchResult>;
  now(): number;
  /** DIP の矩形を物理画素へ */
  toScreen(r: Box): PxBox;
  /** 利用者が窓を閉じた・「開く」を押した（本体の設定に保存する） */
  setClosed(tileId: string, closed: boolean): void;
  records: { load(): DockRecord[]; save(r: DockRecord[]): void };
  /** 状態が変わったとき・お知らせがあるときに画面へ */
  emit(states: Record<string, DockState>, notice: string | null): void;
}

interface Slot {
  tile: Tile;
  id: DockIdentity;
  /** 登録先と「使う窓」。変わったら貼り直す */
  key: string;
  hwnd: Hwnd | null;
  state: DockState;
  /** 置いた後の窓の矩形。ずれたら置き直す */
  placed: PxBox | null;
  /** はみ出しのお知らせを出した */
  noticed: boolean;
  /** こちらで常に手前にした */
  topmost: boolean;
}

/** 位置が「ずれた」とみなす差（px） */
const MOVE_TOLERANCE = 2;
const differs = (a: PxBox, b: PxBox) =>
  Math.abs(a.x - b.x) > MOVE_TOLERANCE ||
  Math.abs(a.y - b.y) > MOVE_TOLERANCE ||
  Math.abs(a.width - b.width) > MOVE_TOLERANCE ||
  Math.abs(a.height - b.height) > MOVE_TOLERANCE;

const keyOf = (t: Tile) => JSON.stringify([t.target, t.dock?.window ?? null]);

/**
 * 「パネル上に表示」のグリッドに、アプリの窓を貼り付けて保つ。
 * オーナー関係は使わず、位置・重なり順・最小化をパネルに合わせてこちらで動かす。
 * Windows の呼び出しの失敗は、そのグリッドの状態（failed など）に変えて、ほかのグリッドの処理を続ける。
 */
export class DockManager {
  private readonly slots = new Map<string, Slot>();
  private readonly records: Map<string, DockRecord>;
  private geom: PanelGeom | null = null;
  private blocked = false;
  private notice: string | null = null;
  private lastEmit = '';

  constructor(private readonly deps: DockDeps) {
    let loaded: DockRecord[] = [];
    try {
      loaded = deps.records.load();
    } catch {
      loaded = [];
    }
    this.records = new Map(loaded.map((r) => [r.tileId, r]));
  }

  /** タイル一覧とパネルの位置が変わったとき */
  update(tiles: Tile[], geom: PanelGeom): void {
    this.geom = geom;
    const wanted = new Map<string, { tile: Tile; id: DockIdentity }>();
    for (const tile of tiles) {
      if (displayOf(tile) !== 'dock') continue;
      const d = dockability(tile.target);
      if (d.ok) wanted.set(tile.id, { tile, id: d.id });
    }
    for (const [tileId, s] of this.slots) {
      const next = wanted.get(tileId);
      if (!next || keyOf(next.tile) !== s.key) {
        this.release(s);
        this.slots.delete(tileId);
      }
    }
    for (const [tileId, { tile, id }] of wanted) {
      const s = this.slots.get(tileId);
      if (s) s.tile = tile;
      else this.slots.set(tileId, { tile, id, key: keyOf(tile), hwnd: null, state: 'missing', placed: null, noticed: false, topmost: false });
    }
    this.syncTopmost();
    if (!this.hidden) for (const s of this.slots.values()) this.settle(s);
    this.flush();
  }

  /** 編集モード・ダイアログ・メニューの間は隠す */
  setBlocked(blocked: boolean): void {
    if (this.blocked === blocked) return;
    this.blocked = blocked;
    if (blocked) this.hideAll();
    else this.showAll();
    this.flush();
  }

  onPanelFocus(): void {
    if (this.hidden) return;
    for (const s of this.docked()) this.q(() => this.deps.win.raise(s.hwnd!), undefined);
  }

  onMinimize(): void {
    if (this.geom) this.geom = { ...this.geom, minimized: true };
    this.hideAll();
    this.flush();
  }

  onRestore(): void {
    if (this.geom) this.geom = { ...this.geom, minimized: false };
    this.showAll();
    this.flush();
  }

  /** 1 秒ごとの確認: 閉じられた窓、ずらされた・最大化された窓、まだ見つからない窓 */
  tick(): void {
    for (const s of this.slots.values()) {
      if (s.hwnd !== null) {
        const h = s.hwnd;
        if (!this.q(() => this.deps.win.exists(h), true)) {
          this.markClosed(s);
          continue;
        }
        if (this.hidden || this.q(() => this.deps.win.isMinimized(h), false)) continue;
        const r = this.q(() => this.deps.win.rect(h), null);
        if (r && s.placed && differs(r, s.placed)) this.placeSlot(s);
      } else if (!this.hidden && (s.state === 'missing' || s.state === 'taken')) {
        this.settle(s);
      }
    }
    this.flush();
  }

  /** 貼り付けたグリッドのホットキー・「開く」 */
  async focusTile(tileId: string): Promise<LaunchResult> {
    const s = this.slots.get(tileId);
    if (s?.hwnd != null && this.q(() => this.deps.win.exists(s.hwnd!), false)) {
      this.q(() => this.deps.win.activate(s.hwnd!), undefined);
      return { ok: true, focused: true };
    }
    return { ok: false, error: 'アプリの窓が見つかりません' };
  }

  /** 貼り付けた窓が前面にあるか（パネル用ホットキーの判定） */
  ownsForeground(): boolean {
    const fg = this.q(() => this.deps.win.foreground(), null);
    return fg !== null && this.docked().some((s) => s.hwnd === fg);
  }

  /** 終了時: すべての窓を表示に戻し、元の位置へ */
  releaseAll(): void {
    for (const s of this.slots.values()) this.release(s);
    this.slots.clear();
    this.records.clear();
    this.saveRecords();
  }

  states(): Record<string, DockState> {
    return Object.fromEntries([...this.slots].map(([id, s]) => [id, s.state]));
  }

  private get hidden(): boolean {
    return this.blocked || !this.geom || this.geom.minimized;
  }

  private docked(): Slot[] {
    return [...this.slots.values()].filter((s) => s.hwnd !== null);
  }

  /** 見えているときに、窓を貼る・置き直す */
  private settle(s: Slot): void {
    if (s.hwnd !== null) {
      this.placeSlot(s);
      return;
    }
    if (s.tile.dock?.closed) {
      s.state = 'closed';
      return;
    }
    this.tryAttach(s);
  }

  private tryAttach(s: Slot): void {
    const list = this.q(() => this.deps.win.list(), [] as WinInfo[]);
    const taken = new Set(this.docked().map((o) => o.hwnd!));
    const rec = this.records.get(s.tile.id);
    const remembered = rec && list.some((w) => w.hwnd === BigInt(rec.hwnd) && w.pid === rec.pid) ? BigInt(rec.hwnd) : null;
    const prefs = s.tile.dock;
    // 「新しく開いた窓」のグリッドは、前回の窓のほかは、すでに開いている窓を持っていかない
    const w = prefs?.window === undefined && remembered === null ? null : pickWindow(list, s.id, prefs, taken, remembered);
    if (w) {
      this.attach(s, w, w.hwnd === remembered ? (rec?.original ?? null) : this.q(() => this.deps.win.rect(w.hwnd), null));
      return;
    }
    const usedElsewhere = list.some((x) => taken.has(x.hwnd) && matchesIdentity(x, s.id) && (prefs?.window === undefined || x.title === prefs.window));
    s.state = usedElsewhere ? 'taken' : 'missing';
  }

  private attach(s: Slot, w: WinInfo, original: PxBox | null): void {
    const win = this.deps.win;
    s.hwnd = w.hwnd;
    s.noticed = false;
    s.topmost = false;
    this.records.set(s.tile.id, { tileId: s.tile.id, hwnd: String(w.hwnd), pid: w.pid, original });
    this.saveRecords();
    if (w.minimized) this.q(() => win.restore(w.hwnd), undefined);
    if (!this.placeSlot(s)) return;
    this.q(() => win.raise(w.hwnd), undefined);
    if (this.geom?.alwaysOnTop) {
      this.q(() => win.setTopmost(w.hwnd, true), undefined);
      s.topmost = true;
    }
  }

  /** 見える枠をグリッドに合わせる。はみ出したら 1 回だけ知らせる */
  private placeSlot(s: Slot): boolean {
    const win = this.deps.win;
    const h = s.hwnd!;
    const geom = this.geom!;
    const want = this.deps.toScreen(dockRect(s.tile, geom.bounds, geom.zoom));
    const r = this.q(() => win.rect(h), null);
    const f = this.q(() => win.frame(h), null);
    if (!r || !f || !this.q(() => win.place(h, placeForFrame(want, r, f)), false)) {
      s.state = 'failed';
      return false;
    }
    s.state = 'docked';
    s.placed = this.q(() => win.rect(h), null);
    const after = this.q(() => win.frame(h), null);
    if (after && overflows(want, after) && !s.noticed) {
      s.noticed = true;
      this.notice = `${s.tile.label || 'アプリ'}はグリッドより大きいため、はみ出しています`;
    }
    return true;
  }

  private hideAll(): void {
    for (const s of this.docked()) this.q(() => this.deps.win.minimize(s.hwnd!), undefined);
  }

  private showAll(): void {
    if (this.hidden) return;
    for (const s of this.slots.values()) {
      if (s.hwnd === null) {
        this.settle(s);
        continue;
      }
      const h = s.hwnd;
      this.q(() => this.deps.win.restore(h), undefined);
      if (this.placeSlot(s)) this.q(() => this.deps.win.raise(h), undefined);
    }
  }

  private syncTopmost(): void {
    const on = !!this.geom?.alwaysOnTop;
    for (const s of this.docked()) {
      if (s.topmost === on) continue;
      this.q(() => this.deps.win.setTopmost(s.hwnd!, on), undefined);
      s.topmost = on;
    }
  }

  private markClosed(s: Slot): void {
    s.hwnd = null;
    s.placed = null;
    s.state = 'closed';
    this.records.delete(s.tile.id);
    this.saveRecords();
    this.deps.setClosed(s.tile.id, true);
  }

  /** 貼り付けをやめる: 常に手前を外し、表示に戻し、元の位置へ */
  private release(s: Slot): void {
    const h = s.hwnd;
    const rec = this.records.get(s.tile.id);
    this.records.delete(s.tile.id);
    this.saveRecords();
    if (h === null || !this.q(() => this.deps.win.exists(h), false)) return;
    const win = this.deps.win;
    if (s.topmost) this.q(() => win.setTopmost(h, false), undefined);
    if (this.q(() => win.isMinimized(h), false)) this.q(() => win.restore(h), undefined);
    if (rec?.original) this.q(() => win.place(h, rec.original!), false);
    s.hwnd = null;
  }

  private saveRecords(): void {
    this.q(() => this.deps.records.save([...this.records.values()]), undefined);
  }

  private flush(): void {
    const states = this.states();
    const key = JSON.stringify(states);
    if (key === this.lastEmit && this.notice === null) return;
    this.lastEmit = key;
    const notice = this.notice;
    this.notice = null;
    this.deps.emit(states, notice);
  }

  /** Windows の呼び出しの例外を、既定の値に変える */
  private q<T>(fn: () => T, fallback: T): T {
    try {
      return fn();
    } catch {
      return fallback;
    }
  }
}
