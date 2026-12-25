import { dockability, type DockIdentity } from '../shared/dockable';
import { dockRect, overflows, placeForFrame } from '../shared/dockGeometry';
import { displayOf, type DockState, type LaunchResult, type Target, type Tile } from '../shared/types';
import type { Box } from '../shared/windowFit';
import { matchesIdentity, pickWindow, windowChoices } from './dockMatch';
import type { Hwnd, PxBox, WinApi, WinInfo } from './win/dockWindow';

/** 貼り付けた窓を確かめる間隔 */
export const DOCK_POLL_MS = 1000;
/** 起動したアプリの窓を待つ時間 */
export const DOCK_START_TIMEOUT_MS = 15000;
/** 新しい窓が出ないとき、前面に来た既存の窓を使うまでの時間（窓を 1 つしか持たないアプリ） */
export const DOCK_REUSE_AFTER_MS = 2000;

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
  /**
   * 貼り付けたときに測ったアプリの最小の見える大きさ（DIP。本体の設定に保存する）。
   * 本体がグリッドを広げたら、広げたタイルを返す（そのまま置くため）
   */
  setMin(tileId: string, min: { width: number; height: number }): Tile | null;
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
  /** 応答なしで置き直せなかった。応答が戻ったら置き直す */
  stale: boolean;
  /** はみ出しのお知らせを出した */
  noticed: boolean;
  /** こちらで常に手前にした */
  topmost: boolean;
  /** 貼り付けたときに測った最小の見える枠（DIP。モニターの倍率に左右されない）。測れなかったら null */
  minDip: { width: number; height: number } | null;
  /** 起動して窓を待っている間: 起動した時刻と、その前からあった窓。title があれば、そのタイトルの窓だけを待つ */
  start: { since: number; before: Set<Hwnd>; title?: string } | null;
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
    const added = new Set<Slot>();
    for (const [tileId, { tile, id }] of wanted) {
      const s = this.slots.get(tileId);
      if (s) s.tile = tile;
      else {
        const slot: Slot = { tile, id, key: keyOf(tile), hwnd: null, state: 'missing', placed: null, stale: false, noticed: false, topmost: false, minDip: null, start: null };
        this.slots.set(tileId, slot);
        added.add(slot);
      }
    }
    this.syncTopmost();
    // パネルを動かすたびに窓を探し直すと重いので、まだ窓のないグリッドを探すのは、新しいグリッドと 1 秒ごとの確認だけ
    if (!this.hidden) for (const s of this.slots.values()) if (s.hwnd !== null || added.has(s)) this.settle(s);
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
    for (const s of this.responsive()) this.q(() => this.deps.win.raise(s.hwnd!), undefined);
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
        if (this.hidden || this.hung(h) || this.q(() => this.deps.win.isMinimized(h), false)) continue;
        // 利用者がドラッグしている最中は戻さない（手を離した後の確認で戻す）
        if (this.q(() => this.deps.win.inMoveSize(h), false)) continue;
        const r = this.q(() => this.deps.win.rect(h), null);
        if (r && (s.stale || (s.placed && differs(r, s.placed)))) this.placeSlot(s);
      } else if (!this.hidden && s.start) {
        this.waitForWindow(s);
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
      if (!this.hung(s.hwnd)) this.q(() => this.deps.win.activate(s.hwnd!), undefined);
      return { ok: true, focused: true };
    }
    if (!s) return { ok: false, error: 'このグリッドはパネル上に表示する設定ではありません' };
    // 起動して窓を待っている間は、もう一度起動しない
    if (s.start) return { ok: true, focused: false };
    if (s.tile.dock?.closed) {
      this.deps.setClosed(s.tile.id, false);
      s.tile = { ...s.tile, dock: { ...s.tile.dock, closed: false } };
    }
    s.hwnd = null;
    s.state = 'missing';
    if (!this.hidden) {
      this.settle(s);
      // 選んだタイトルの窓がなければ、アプリを起動してその窓を待つ（付箋のメモなど）
      const title = s.tile.dock?.window;
      if (title !== undefined && s.hwnd === null && s.state === 'missing') {
        this.startLaunch(s, this.q(() => this.deps.win.list(), [] as WinInfo[]), title);
      }
    }
    this.flush();
    return { ok: true, focused: false };
  }

  /** 登録ダイアログの「使う窓」: 今開いているそのアプリの窓（同じタイトルは 1 つ） */
  choices(target: Target): { title: string }[] {
    const d = dockability(target);
    if (!d.ok) return [];
    const titles = windowChoices(this.q(() => this.deps.win.list(), [] as WinInfo[]), d.id).map((w) => w.title);
    return [...new Set(titles)].map((title) => ({ title }));
  }

  /** 貼り付けた窓が前面にあるか（パネル用ホットキーの判定） */
  ownsForeground(): boolean {
    const fg = this.q(() => this.deps.win.foreground(), null);
    return fg !== null && this.docked().some((s) => s.hwnd === fg);
  }

  /**
   * 終了時: すべての窓を表示に戻し、元の位置へ。
   * 新しく開いた窓はその場に残すので記録も残し、次の起動で同じ窓を貼り直す（2 つ目を起動しない）
   */
  releaseAll(): void {
    const keep: DockRecord[] = [];
    for (const s of this.slots.values()) {
      const rec = this.records.get(s.tile.id);
      const h = s.hwnd;
      if (rec && rec.original === null && h !== null && this.q(() => this.deps.win.exists(h), false)) keep.push(rec);
      this.release(s);
    }
    this.slots.clear();
    this.records.clear();
    for (const rec of keep) this.records.set(rec.tileId, rec);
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

  /** 応答なしの窓は動かさない（Windows は相手の返事を待つので、パネルまで固まる） */
  private hung(h: Hwnd): boolean {
    return this.q(() => this.deps.win.isHung(h), false);
  }

  private responsive(): Slot[] {
    return this.docked().filter((s) => !this.hung(s.hwnd!));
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
    // 起動して待っている間と、失敗した後（「開く」を待つ）は何もしない。
    // 「新しく開いた窓」のグリッドは、起動しても別のグリッドの窓しかなかったら、繰り返し起動しない
    if (s.start || s.state === 'failed') return;
    if (s.state === 'taken' && s.tile.dock?.window === undefined) return;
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
    if (prefs?.window === undefined) {
      this.startLaunch(s, list);
      return;
    }
    const usedElsewhere = list.some((x) => taken.has(x.hwnd) && matchesIdentity(x, s.id) && x.title === prefs.window);
    s.state = usedElsewhere ? 'taken' : 'missing';
  }

  /** アプリを起動し、その前からあった窓を控えて、新しく開いた窓を待つ */
  private startLaunch(s: Slot, list: WinInfo[], title?: string): void {
    const target = s.tile.target;
    if (!target) return;
    s.state = 'starting';
    const start = { since: this.deps.now(), before: new Set(list.filter((w) => matchesIdentity(w, s.id)).map((w) => w.hwnd)), title };
    s.start = start;
    const fail = (why: string) => {
      if (s.start !== start) return;
      s.start = null;
      s.state = 'failed';
      this.notice = `${s.tile.label || 'アプリ'}を起動できませんでした: ${why}`;
      this.flush();
    };
    this.deps.launch(target).then(
      (r) => {
        if (!r.ok) fail(r.error);
      },
      (e: unknown) => fail(e instanceof Error ? e.message : String(e)),
    );
  }

  /** 起動後の確認: 新しい窓 → （2 秒後から）前面に来た既存の窓 → 15 秒で諦める */
  private waitForWindow(s: Slot): void {
    const start = s.start!;
    const list = this.q(() => this.deps.win.list(), [] as WinInfo[]);
    const taken = new Set(this.docked().map((o) => o.hwnd!));
    if (start.title !== undefined) {
      // 選んだタイトルの窓だけを待つ。見つからなければ「窓が見つかりません」に戻す（自動では起動し直さない）
      const titled = list.find((w) => matchesIdentity(w, s.id) && w.title === start.title && !taken.has(w.hwnd));
      if (titled) {
        s.start = null;
        this.attach(s, titled, this.q(() => this.deps.win.rect(titled.hwnd), null));
      } else if (this.deps.now() - start.since >= DOCK_START_TIMEOUT_MS) {
        s.start = null;
        s.state = 'missing';
        this.notice = `${s.tile.label || 'アプリ'}の窓が見つかりませんでした`;
      }
      return;
    }
    const fresh = list.find((w) => matchesIdentity(w, s.id) && !start.before.has(w.hwnd) && !taken.has(w.hwnd));
    if (fresh) {
      s.start = null;
      this.attach(s, fresh, null);
      return;
    }
    const elapsed = this.deps.now() - start.since;
    if (elapsed >= DOCK_REUSE_AFTER_MS) {
      const fg = this.q(() => this.deps.win.foreground(), null);
      const existing = fg === null ? undefined : list.find((w) => w.hwnd === fg && matchesIdentity(w, s.id));
      if (existing && taken.has(existing.hwnd)) {
        s.start = null;
        s.state = 'taken';
        return;
      }
      if (existing) {
        s.start = null;
        this.attach(s, existing, this.q(() => this.deps.win.rect(existing.hwnd), null));
        return;
      }
    }
    if (elapsed >= DOCK_START_TIMEOUT_MS) {
      s.start = null;
      s.state = 'failed';
      this.notice = `${s.tile.label || 'アプリ'}の窓が見つかりませんでした`;
    }
  }

  private attach(s: Slot, w: WinInfo, original: PxBox | null): void {
    const win = this.deps.win;
    s.hwnd = w.hwnd;
    s.noticed = false;
    s.topmost = false;
    this.records.set(s.tile.id, { tileId: s.tile.id, hwnd: String(w.hwnd), pid: w.pid, original });
    this.saveRecords();
    if (this.hung(w.hwnd)) {
      s.state = 'docked';
      s.stale = true;
      return;
    }
    if (w.minimized) this.q(() => win.restore(w.hwnd), undefined);
    this.measure(s);
    if (!this.placeSlot(s)) return;
    this.q(() => win.raise(w.hwnd), undefined);
    if (this.geom?.alwaysOnTop) {
      this.q(() => win.setTopmost(w.hwnd, true), undefined);
      s.topmost = true;
    }
  }

  /** DIP 1 あたりの画素数（表示倍率） */
  private scale(): number {
    const b = this.geom!.bounds;
    return this.deps.toScreen({ x: b.x, y: b.y, width: 1000, height: 1000 }).width / 1000;
  }

  /**
   * アプリの最小の見える大きさを測る: グリッドの左上に 1×1 で置くと、アプリの最小の大きさまでしか縮まない。
   * 測れたら DIP に直して本体に知らせる（グリッドを広げるため）。本体が広げたら、そのグリッドに置く
   */
  private measure(s: Slot): void {
    const win = this.deps.win;
    const h = s.hwnd!;
    const geom = this.geom!;
    const want = this.deps.toScreen(dockRect(s.tile, geom.bounds, geom.zoom));
    if (!this.q(() => win.place(h, { x: want.x, y: want.y, width: 1, height: 1 }), false)) return;
    const f = this.q(() => win.frame(h), null);
    if (!f || f.width <= 1 || f.height <= 1) return;
    const k = this.scale();
    s.minDip = { width: f.width / k, height: f.height / k };
    const grown = this.deps.setMin(s.tile.id, { width: Math.round(s.minDip.width), height: Math.round(s.minDip.height) });
    if (grown) s.tile = grown;
  }

  /** アプリの最小の見える大きさ（画素）。測った値、なければ保存してある値を、今のモニターの倍率で */
  private minPxOf(s: Slot): { width: number; height: number } | null {
    const m = s.minDip ?? s.tile.dock?.min;
    if (!m) return null;
    const k = this.scale();
    return { width: Math.round(m.width * k), height: Math.round(m.height * k) };
  }

  /** 見える枠をグリッドに合わせる。グリッドがアプリの最小の大きさより小さければ置かずに隠す */
  private placeSlot(s: Slot): boolean {
    const win = this.deps.win;
    const h = s.hwnd!;
    // 応答なしの間は置き直さない（応答が戻ったら 1 秒ごとの確認で戻す）
    if (this.hung(h)) {
      s.stale = true;
      return false;
    }
    s.stale = false;
    const geom = this.geom!;
    const want = this.deps.toScreen(dockRect(s.tile, geom.bounds, geom.zoom));
    const min = this.minPxOf(s);
    if (min && overflows(want, { ...want, ...min })) {
      // 入りきらない: 窓を隠して「入りきりません」。グリッドが広がったら置き直す
      if (s.state !== 'nospace' || !this.q(() => win.isMinimized(h), true)) this.q(() => win.minimize(h), undefined);
      s.state = 'nospace';
      s.placed = null;
      return false;
    }
    if (s.state === 'nospace') {
      this.q(() => win.restore(h), undefined);
      s.state = 'docked';
      if (!this.placeSlot(s)) return false;
      this.q(() => win.raise(h), undefined);
      return true;
    }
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
    for (const s of this.responsive()) this.q(() => this.deps.win.minimize(s.hwnd!), undefined);
  }

  private showAll(): void {
    if (this.hidden) return;
    for (const s of this.slots.values()) {
      if (s.hwnd === null) {
        this.settle(s);
        continue;
      }
      const h = s.hwnd;
      if (this.hung(h)) continue;
      // 入りきらない窓は出さない（グリッドが広がれば placeSlot が戻す）
      if (s.state === 'nospace') {
        this.placeSlot(s);
        continue;
      }
      this.q(() => this.deps.win.restore(h), undefined);
      if (this.placeSlot(s)) this.q(() => this.deps.win.raise(h), undefined);
    }
  }

  private syncTopmost(): void {
    const on = !!this.geom?.alwaysOnTop;
    for (const s of this.responsive()) {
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
    if (h === null || !this.q(() => this.deps.win.exists(h), false) || this.hung(h)) return;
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
