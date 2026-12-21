# マイパネル UI 刷新 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 参考 UI（Monolith Grid）のモノトーンのデザインで画面を作り直し、パネルを横長（グリッド 80×60）の常時表示ウィンドウにし、タイルのアイコンを Windows のシェルから取得した実物にする。

**Architecture:** 既存の 3 層（`src/shared` 純粋ロジック / `src/main` Electron 本体 / `src/renderer` Preact 画面）をそのまま使う。新しい判断（種類の分類、検索、1×1 などのサイズ、ウィンドウの大きさと位置、CPU 計算、メッセージの順番）は純粋関数にして単体テストで固め、Windows 依存（シェルのアイコン）は注入できる関数に閉じ込める。画面は `PanelApi` だけに依存し、ブラウザ自動テストではモックする。

**Tech Stack:** 既存のまま（Electron 45, TypeScript strict, Preact 11, esbuild, vitest 5, @playwright/test 1.63.0, koffi 2.16.4, electron-builder 26）。追加: `@fontsource/instrument-sans`, `@fontsource/wix-madefor-display`, `@fontsource/source-code-pro`, `material-symbols`（いずれも devDependencies。ビルド時に woff2 を `dist/renderer/fonts/` へコピー）

**Spec:** `docs/superpowers/specs/2026-12-18-mypanel-redesign-design.md`（前提: `docs/superpowers/specs/2026-12-18-personal-launcher-design.md`）

## Global Constraints

- 画面の文言は日本語。表示名 `マイパネル`、ブランド表記 `MY PANEL`、productName `MyPanel`、appId `com.mypanel.launcher`（変更しない）
- 目盛り: `GRID_W = 80`, `GRID_H = 60`（整数座標）。`MIN_TILE = 3`, `SNAP_UNITS = 2` は据え置き。`GRID` 定数は廃止
- すぐ選べるサイズ: `1x1 = 20×20`, `2x1 = 40×20`, `2x2 = 40×40`（目盛り）
- ウィンドウの寸法（CSS px、画面とウィンドウ計算で同じ定数を使う）: `HEADER_H = 168`, `FOOTER_H = 40`, `GRID_PAD = 20`。グリッド幅 = `width − 2×GRID_PAD`、グリッド高さ = グリッド幅 × 3/4、ウィンドウ高さ = `HEADER_H + 2×GRID_PAD + グリッド高さ + FOOTER_H`
- パネル横幅: 既定 `960`、`PANEL_MIN = 720`、`PANEL_MAX = 1600`。古い値は範囲に丸める
- 作業領域に入らないときは `zoom = min(1, 作業領域幅/幅, 作業領域高/高さ)` で全体を縮小（`webContents.setZoomFactor`）
- 色（CSS 変数名と値）: `--c-surface #FFFFFF`, `--c-grid-bg #F9F9F9`, `--c-low #F3F3F3`, `--c-container #EEEEEE`, `--c-line #C6C6C6`, `--c-strong #000000`, `--c-text #1B1B1B`, `--c-sub #474747`, `--c-primary #000000`, `--c-on-primary #E2E2E2`, `--c-primary-hover #3B3B3B`, `--c-error #BA1A1A`。これ以外の色は使わない（幕は `rgba(0,0,0,.4)`）
- フォント: 見出し `"Wix Madefor Display"`、本文 `"Instrument Sans"`、等幅 `"Source Code Pro"`、日本語は各スタックの後ろに `"Yu Gothic UI", "Meiryo", sans-serif`。記号は `"Material Symbols Outlined"`。すべて同梱、CSP は `font-src 'self'`
- 角丸: タイル 6px、ボタン・入力欄・タブ・チップ 4px、ダイアログ 12px。影はダイアログだけ
- 種類ラベル: `APP` / `SYS` / `DIR` / `FILE` / `URL`。タブ: `all`（すべて）/ `app`（アプリ）/ `system`（Windows 機能）/ `files`（ファイル・フォルダー）/ `url`（URL）
- 実行ファイル扱いの拡張子: `.exe .com .bat .cmd .lnk .msc`
- セキュリティ設定（contextIsolation, sandbox, nodeIntegration なし, CSP, ページ移動禁止）は維持
- 既存の data-testid は、本計画で名前を挙げて変えるもの以外は残す（テストの書き換えを最小にするため）。特に `toast`（メッセージ）、`edit-toggle`（配置を編集）、`toolbar-done` / `toolbar-match` / `toolbar-delete`（編集モードの案内の行のボタン）、`tile`、`panel` は同じ名前で新しい部品に付ける

## Review Focus

1. **以前の版の config.json**（60×60 の配置、`color`、`hideOnBlur`/`hideAfterLaunch`、正方形の `panelSize: 600`）→ 配置はそのまま、起動時に「直しました」の通知を出さない（廃止した項目は修理件数に数えない）。→ Task 2 にテスト
2. **小さい画面・外したモニター**（作業領域 1280×680、保存位置が今はない画面の上）→ パネル全体が見え、位置は中央に戻る。→ Task 5 にテスト
3. **日本語入力中の検索欄**（変換確定の Enter、変換取り消しの Esc）→ 起動も検索の消去もしない。→ Task 8 にテスト
4. **画面側が持っている古いウィンドウ位置**（移動した後に画面側が設定を保存）→ 本体が記録した新しい位置が消えない。→ Task 5 にテスト
5. **アイコンが取れない・遅い**（未インストールのストアアプリ、存在しないパス、シェルの例外）→ 記号の表示に落ち、例外で画面や本体が止まらない。→ Task 4 にテスト

---

## File Structure

```
src/shared/types.ts        変更: GRID_W/GRID_H, QUICK_SIZES, 寸法定数, Settings, Tile から color を削除
src/shared/layout.ts       変更: 80×60 の範囲, applyQuickSize, findAddSpot
src/shared/config.ts       変更: 新しい設定の読み込み・互換性
src/shared/presets.ts      変更: glyph → symbol / iconSources / shortcut / kind / folder
src/shared/tileInfo.ts     新規: 種類の分類、タブ、検索、補足文、ホットキー表示、先頭の一致
src/shared/windowFit.ts    新規: ウィンドウの大きさ・位置・縮小率（panelGeometry.ts を置き換え）
src/shared/api.ts, ipc.ts  変更: PanelApi（getTileInfo, minimize, close, getStats 追加 / hidePanel, setEditing, getIcon 削除）
src/main/icons.ts          変更: createTileInfoResolver（アイコン・フォルダー判定・場所）
src/main/win/shellIcon.ts  新規: IShellItemImageFactory でアイコンの画素を取る（koffi）
src/main/systemStats.ts    新規: CPU・メモリ
src/main/panelWindow.ts    変更: 普通のウィンドウ、最小化・復帰・常に手前・位置の記録
src/main/main.ts, ipc.ts   変更: トレイ削除、配線
src/main/tray.ts, panelGeometry.ts  削除
src/preload/preload.ts     変更: PanelApi に合わせる
src/renderer/
  Sym.tsx                  新規: Material Symbols の記号
  Header.tsx               新規: 上の帯（3 行、編集中は 3 行目が案内）
  StatusBar.tsx            新規: 下の帯（CPU・メモリ、メッセージ、ホットキー）
  statusQueue.ts           新規: メッセージの順番と表示時間（純粋）
  TileView.tsx             作り直し
  Panel.tsx                変更: 80×60、薄く表示、1×1 などの切り替え
  App.tsx                  変更: 検索・タブ・追加・未登録グリッドの破棄・配線
  TileDialog.tsx, SettingsDialog.tsx  変更: 見た目、色・隠す設定の削除
  Toolbar.tsx, Toast.tsx   削除
  styles.css               作り直し / index.html: CSP に font-src
scripts/build.mjs          変更: フォントのコピーと fonts.css の生成
scripts/make-icon.mjs      変更: モノトーンのアイコン
tests/unit/*, tests/e2e/*, tests/electron/smoke.spec.ts  変更・追加
```

---

### Task 1: 目盛り 80×60 とすぐ選べるサイズ

**Files:**
- Modify: `src/shared/types.ts`, `src/shared/layout.ts`, `src/renderer/Panel.tsx`
- Test: `tests/unit/layout.test.ts`

**Interfaces:**
- Produces:
  - `types.ts`: `GRID_W = 80`, `GRID_H = 60`（`GRID` は削除）、`type QuickSize = '1x1' | '2x1' | '2x2'`、`QUICK_SIZES: Record<QuickSize, { w: number; h: number }>`
  - `layout.ts`: 既存関数はすべて `x` 方向を `GRID_W`、`y` 方向を `GRID_H` で判定。`applyQuickSize(tile: Tile, size: QuickSize, tiles: Tile[]): MatchResult`、`findAddSpot(tiles: Tile[]): Rect | null`、`quickSizeOf(r: Rect): QuickSize | null`
  - `Panel.tsx`: `pctX(v) = v / GRID_W * 100%`, `pctY(v) = v / GRID_H * 100%`。パネル要素は `aspect-ratio: 4 / 3`、1 目盛りの px は `幅 / GRID_W`

- [ ] **Step 1: 失敗するテストを書く**（`tests/unit/layout.test.ts` の GRID を使う既存テストを新定数に直したうえで追加）

```ts
test('inBounds: x は 80、y は 60 まで', () => {
  expect(inBounds({ x: 60, y: 0, w: 20, h: 20 })).toBe(true);
  expect(inBounds({ x: 61, y: 0, w: 20, h: 20 })).toBe(false);
  expect(inBounds({ x: 0, y: 41, w: 20, h: 20 })).toBe(false);
});
test('applyQuickSize: 左上を固定して 2x2 にする', () => {
  const t = tile('a', 10, 10, 5, 5);
  expect(applyQuickSize(t, '2x2', [t])).toEqual({ ok: true, rect: { x: 10, y: 10, w: 40, h: 40 } });
});
test('applyQuickSize: はみ出すときは内側へずらす', () => {
  const t = tile('a', 70, 50, 5, 5);
  expect(applyQuickSize(t, '2x1', [t])).toEqual({ ok: true, rect: { x: 40, y: 40, w: 40, h: 20 } });
});
test('applyQuickSize: 重なるなら変えない', () => {
  const t = tile('a', 0, 0, 5, 5), b = tile('b', 25, 0, 5, 5);
  expect(applyQuickSize(t, '2x1', [t, b])).toEqual({ ok: false, reason: 'overlap' });
});
test('findAddSpot: 上の行から左から順に 1x1 の入る場所', () => {
  expect(findAddSpot([tile('a', 0, 0, 20, 20)])).toEqual({ x: 20, y: 0, w: 20, h: 20 });
});
test('findAddSpot: 1x1 が入らなければ 10, 5 と小さくして探す / どこにも入らなければ null', () => {
  const full = (s: number) => /* 80×60 を s 刻みで埋め、1 か所だけ 10×10 空ける */ fillExcept(s, { x: 70, y: 50, w: 10, h: 10 });
  expect(findAddSpot(full(10))).toEqual({ x: 70, y: 50, w: 10, h: 10 });
  expect(findAddSpot([tile('all', 0, 0, 80, 60)])).toBeNull();
});
test('quickSizeOf: 20×20 は 1x1、それ以外は null', () => {
  expect(quickSizeOf({ x: 3, y: 3, w: 40, h: 20 })).toBe('2x1');
  expect(quickSizeOf({ x: 0, y: 0, w: 21, h: 20 })).toBeNull();
});
```

（`tile(id,x,y,w,h)` と `fillExcept(step, hole)` はテストファイル内のヘルパー）

- [ ] **Step 2: 実行して失敗を確認** — Run: `npx vitest run tests/unit/layout.test.ts` / Expected: FAIL（`GRID_W` / `applyQuickSize` などが無い）
- [ ] **Step 3: 実装** — `GRID` の参照をすべて `GRID_W`/`GRID_H` に置き換え（`rg -n "\bGRID\b" src tests` が 0 件になること）。`applyQuickSize`: 大きさを `QUICK_SIZES[size]` にし、`x = min(tile.x, GRID_W − w)`, `y = min(tile.y, GRID_H − h)`、`canPlace` が偽なら `{ ok: false, reason: 'overlap' }`。`findAddSpot`: `[20, 10, 5]` の順に `findFreeSpot(s, s, tiles)` を試す。
- [ ] **Step 4: 実行して通過を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS、型エラーなし（画面の e2e はこの時点で一部落ちてよい。Task 7 以降で直す）
- [ ] **Step 5: Commit** — `git commit -m "feat: 目盛りを 80×60 に広げ、1×1・2×1・2×2 のサイズ計算を追加"`

---

### Task 2: 設定の項目と以前の設定ファイルの読み込み

**Files:**
- Modify: `src/shared/types.ts`, `src/shared/config.ts`
- Test: `tests/unit/config.test.ts`, `tests/unit/store.test.ts`（既存の color 等の期待を更新）

**Interfaces:**
- Produces:
  - `Settings = { panelHotkey: string; panelSize: number; alwaysOnTop: boolean; launchAtLogin: boolean; windowPosition: { x: number; y: number } | null }`（`hideOnBlur`, `hideAfterLaunch` は削除）
  - `DEFAULT_SETTINGS = { panelHotkey: 'Control+Alt+Space', panelSize: 960, alwaysOnTop: false, launchAtLogin: false, windowPosition: null }`
  - `PANEL_MIN = 720`, `PANEL_MAX = 1600`
  - `Tile` から `color` を削除（`TILE_COLORS`, `TileColor` も削除）
  - `defaultConfig()` のサンプル 5 つは 1×1（20×20）で `(0,0) (20,0) (40,0) (0,20) (20,20)`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('以前の版の設定はそのまま読め、廃止した項目は修理に数えない', () => {
  const legacy = { version: 1, settings: { panelHotkey: 'Control+Alt+Space', panelSize: 600, hideOnBlur: true, hideAfterLaunch: false, launchAtLogin: true },
    tiles: [{ id: 'a', x: 2, y: 2, w: 18, h: 18, label: '設定', color: 'blue', trigger: 'double', hotkey: null, target: { kind: 'system', presetId: 'settings-home' } }] };
  const r = parseConfig(legacy);
  expect(r).toMatchObject({ ok: true, dropped: 0, repaired: 0 });
  if (!r.ok) return;
  expect(r.config.tiles[0]).toEqual({ id: 'a', x: 2, y: 2, w: 18, h: 18, label: '設定', trigger: 'double', hotkey: null, target: { kind: 'system', presetId: 'settings-home' } });
  expect(r.config.settings).toEqual({ panelHotkey: 'Control+Alt+Space', panelSize: 720, alwaysOnTop: false, launchAtLogin: true, windowPosition: null });
});
test('右側（x が 60 以上）に置いたグリッドも有効', () => { /* x: 60, w: 20 のグリッドが dropped 0 で残る */ });
test('windowPosition は有限の数 2 つのときだけ使う', () => {
  expect(settingsOf({ windowPosition: { x: -1200, y: 40 } }).windowPosition).toEqual({ x: -1200, y: 40 });
  expect(settingsOf({ windowPosition: { x: 'a', y: 1 } }).windowPosition).toBeNull();
});
test('alwaysOnTop は真偽値だけ', () => { expect(settingsOf({ alwaysOnTop: 'yes' }).alwaysOnTop).toBe(false); });
```

（`settingsOf(partial)` は `parseConfig` に包んで settings を返すテスト内ヘルパー）

- [ ] **Step 2: 実行して失敗を確認** — Run: `npx vitest run tests/unit/config.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装** — `parseSettings`/`parseTile` を新しい型に合わせる。未知・廃止のキーは黙って捨てる（`repaired` を増やさない）。`windowPosition` は負の座標も許す（左側のモニター）。
- [ ] **Step 4: 実行して通過を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: 単体テスト PASS。`tsc` は画面側の `color`/`hideOnBlur` 参照で落ちる → 画面側の参照はこのタスクで削除する（色の選択 UI、「外クリックで隠す」「起動後に隠す」のチェック、`hideAfterLaunch` の分岐、関連する e2e テスト `color-*`, `settings-hide-*` を削除）。最終的に `tsc` が通ること
- [ ] **Step 5: Commit** — `git commit -m "feat: 常に手前・ウィンドウ位置の設定を追加し、色と隠す設定を廃止"`

---

### Task 3: 種類の分類・検索・補足文（純粋ロジック）とプリセットの作り直し

**Files:**
- Create: `src/shared/tileInfo.ts`
- Modify: `src/shared/presets.ts`
- Test: `tests/unit/tileInfo.test.ts`（新規）, `tests/unit/presets.test.ts`

**Interfaces:**
- Produces:
  - `presets.ts`: `Preset = { id; label; category: PresetCategory; command: Command; symbol: string; kind: 'SYS' | 'DIR' | 'APP'; iconSources: string[]; shortcut?: string; folder?: KnownFolder }`（`glyph` は削除）。`KnownFolder = 'home' | 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos'`（Electron `app.getPath` の名前）
  - `tileInfo.ts`:
    - `type TileKind = 'APP' | 'SYS' | 'DIR' | 'FILE' | 'URL'`、`type Category = 'all' | 'app' | 'system' | 'files' | 'url'`
    - `interface TargetInfo { icon: string | null; isDir: boolean | null; location: string | null }`（本体が返す。Task 4）
    - `tileKind(target: Target, isDir: boolean | null): TileKind`
    - `categoryOf(kind: TileKind): Exclude<Category, 'all'>`
    - `inCategory(tile: Tile, cat: Category, isDir: boolean | null): boolean`
    - `matchesQuery(tile: Tile, query: string): boolean`
    - `subtitle(tile: Tile, info: TargetInfo | null): string`
    - `formatHotkey(acc: string): string`
    - `firstMatch(tiles: Tile[], pred: (t: Tile) => boolean): Tile | null`
    - `fallbackSymbol(kind: TileKind): string`（`APP: 'apps'`, `SYS: 'settings'`, `DIR: 'folder'`, `FILE: 'description'`, `URL: 'language'`）

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('tileKind: 登録の種類ではなく中身で分ける', () => {
  expect(tileKind({ kind: 'app', appId: 'x', name: 'X' }, null)).toBe('APP');
  expect(tileKind({ kind: 'path', path: 'C:\\Tools\\a.exe' }, false)).toBe('APP');
  expect(tileKind({ kind: 'path', path: 'D:\\Projects' }, true)).toBe('DIR');
  expect(tileKind({ kind: 'path', path: 'D:\\Projects' }, null)).toBe('DIR');      // 調べられない: 拡張子なし → DIR
  expect(tileKind({ kind: 'path', path: 'D:\\メモ 1.txt' }, null)).toBe('FILE');
  expect(tileKind({ kind: 'system', presetId: 'downloads' }, null)).toBe('DIR');
  expect(tileKind({ kind: 'system', presetId: 'calc' }, null)).toBe('APP');
  expect(tileKind({ kind: 'system', presetId: 'taskmgr' }, null)).toBe('SYS');
  expect(tileKind({ kind: 'url', url: 'https://example.com' }, null)).toBe('URL');
});
test('categoryOf: DIR と FILE は files', () => { expect(categoryOf('FILE')).toBe('files'); expect(categoryOf('SYS')).toBe('system'); });
test('matchesQuery: 名前と登録先を大文字小文字無視の部分一致で探す', () => {
  const t = tileWith({ label: '作業', target: { kind: 'path', path: 'D:\\Projects\\Monolith' } });
  expect(matchesQuery(t, 'monolith')).toBe(true);
  expect(matchesQuery(t, '作業')).toBe(true);
  expect(matchesQuery(t, '  ')).toBe(true);
  expect(matchesQuery(tileWith({ label: 'T', target: { kind: 'system', presetId: 'taskmgr' } }), 'タスク')).toBe(true); // プリセット名
});
test('subtitle: ホットキー > パス / ドメイン / ショートカット / 分類名 / アプリ', () => {
  expect(subtitle(tileWith({ hotkey: 'Control+Alt+V', target: { kind: 'path', path: 'D:\\a' } }), null)).toBe('Ctrl + Alt + V');
  expect(subtitle(tileWith({ target: { kind: 'path', path: 'D:\\Projects' } }), null)).toBe('D:\\Projects');
  expect(subtitle(tileWith({ target: { kind: 'url', url: 'https://www.example.com/a?b' } }), null)).toBe('www.example.com');
  expect(subtitle(tileWith({ target: { kind: 'system', presetId: 'settings-home' } }), null)).toBe('Win + I');
  expect(subtitle(tileWith({ target: { kind: 'system', presetId: 'services' } }), null)).toBe('管理ツール');
  expect(subtitle(tileWith({ target: { kind: 'system', presetId: 'downloads' } }), { icon: null, isDir: true, location: 'C:\\Users\\u\\Downloads' })).toBe('C:\\Users\\u\\Downloads');
  expect(subtitle(tileWith({ target: { kind: 'system', presetId: 'this-pc' } }), null)).toBe('Windows のフォルダー');
  expect(subtitle(tileWith({ target: { kind: 'app', appId: 'x', name: 'X' } }), null)).toBe('アプリ');
  expect(subtitle(tileWith({ target: null }), null)).toBe('未設定');
});
test('formatHotkey', () => { expect(formatHotkey('Control+Shift+Super+F5')).toBe('Ctrl + Shift + Win + F5'); });
test('firstMatch: 一番上、同じ高さなら一番左', () => { /* (30,0),(0,0),(0,20) → id at (0,0) */ });
```

`presets.test.ts` に追加:

```ts
test('すべてのプリセットに記号・種類・アイコンの取り元がある', () => {
  for (const p of PRESETS) { expect(p.symbol).toMatch(/^[a-z_]+$/); expect(p.iconSources.length).toBeGreaterThan(0); expect(['SYS','DIR','APP']).toContain(p.kind); }
});
test('フォルダーは DIR、標準ツールは APP、ほかは SYS', () => { /* category 'フォルダ'→DIR, 'ツール'→APP, それ以外→SYS */ });
test('絵文字を使わない', () => { for (const p of PRESETS) expect(JSON.stringify(p)).not.toMatch(/\p{Extended_Pictographic}/u); });
```

- [ ] **Step 2: 実行して失敗を確認** — Run: `npx vitest run tests/unit/tileInfo.test.ts tests/unit/presets.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装**
  - プリセットの値の決め方: 設定ページは `iconSources: ['shell:AppsFolder\\windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel']`、`settings-home` の `shortcut: 'Win + I'`。管理ツールは各実行ファイル・.msc・.cpl の `%SystemRoot%\\System32\\…` の完全パス（例 `C:\\Windows\\System32\\Taskmgr.exe`、`shortcut: 'Ctrl + Shift + Esc'`、エクスプローラー `Win + E`、画面の切り取り `Win + Shift + S`、ロック `Win + L`）。フォルダーは `shell:Downloads` などのシェル名と `folder`。標準ツールはストアアプリの AppID を先、`System32` の exe を後ろ（例 電卓 `shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App`, `C:\\Windows\\System32\\calc.exe`）。`C:\\Windows` は固定値でよい（本体側で `%SystemRoot%` に置き換える。Task 4）
  - `subtitle` の分類名は `Preset.category`、フォルダーで `location` が null なら「Windows のフォルダー」、`target === null` は「未設定」
  - `matchesQuery` の対象: `label`、パス、URL、アプリ名、プリセットの `label`
- [ ] **Step 4: 実行して通過を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS（`glyph` を参照していた `TileView`/`TileDialog` は、このタスクでは `symbol` を `<span class="sym">` に出す仮対応でよい）
- [ ] **Step 5: Commit** — `git commit -m "feat: 種類の分類・検索・補足文と、絵文字をやめたプリセット"`

---

### Task 4: Windows のシェルからアイコンを取る

**Files:**
- Create: `src/main/win/shellIcon.ts`
- Modify: `src/main/icons.ts`, `src/shared/api.ts`, `src/shared/ipc.ts`, `src/preload/preload.ts`, `src/main/ipc.ts`, `src/main/main.ts`
- Test: `tests/unit/icons.test.ts`（新規）

**Interfaces:**
- Consumes: `Preset.iconSources`, `Preset.folder`（Task 3）、`TargetInfo`（Task 3）
- Produces:
  - `shellIcon.ts`: `shellIconPng(parsingName: string, sizePx: number): Buffer | null`（Windows 専用。失敗はすべて null、例外を投げない）
  - `icons.ts`:
    - `iconSourcesFor(target: Target, systemRoot: string): string[]`
    - `interface TileInfoDeps { shellIcon(name: string, size: number): Buffer | null; fileIcon(path: string): Promise<string | null>; stat(path: string): Promise<'dir' | 'file' | null>; knownFolder(name: KnownFolder): string | null; systemRoot: string }`
    - `createTileInfoResolver(deps: TileInfoDeps): (target: Target) => Promise<TargetInfo>`（同じ target は同じ Promise を返す）
  - `PanelApi.getTileInfo(target: Target): Promise<TargetInfo>`（`getIcon` を置き換え）、`IPC.getTileInfo = 'panel:get-tile-info'`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('iconSourcesFor: アプリはアプリ ID を先に、ショートカット・exe を後ろに', () => {
  expect(iconSourcesFor({ kind: 'app', appId: 'A!b', name: 'A', lnkPath: 'C:\\s.lnk', exePath: 'C:\\a.exe' }, 'C:\\Windows'))
    .toEqual(['shell:AppsFolder\\A!b', 'C:\\s.lnk', 'C:\\a.exe']);
});
test('iconSourcesFor: プリセットの C:\\Windows は実際の SystemRoot に置き換える', () => {
  expect(iconSourcesFor({ kind: 'system', presetId: 'taskmgr' }, 'D:\\WIN')).toContain('D:\\WIN\\System32\\Taskmgr.exe');
});
test('最初に取れた取り元のアイコンを data URL で返す', async () => {
  const r = createTileInfoResolver(fakeDeps({ shellIcon: (n) => (n.endsWith('.lnk') ? PNG : null) }));
  expect((await r({ kind: 'app', appId: 'A!b', name: 'A', lnkPath: 'C:\\s.lnk' })).icon).toBe('data:image/png;base64,' + PNG.toString('base64'));
});
test('シェルで取れなければ fileIcon、それも無ければ null', async () => { /* path target, shellIcon→null, fileIcon→'data:x' → 'data:x'; 両方 null → null */ });
test('シェルが例外を投げても null で続ける', async () => { /* shellIcon throws → info.icon は fileIcon の結果 */ });
test('URL は既定のブラウザーのアイコン（.url の関連付け）を fileIcon で取る', async () => { /* fileIcon が 'x.url' で終わるパスで呼ばれる */ });
test('isDir: パスは stat の結果、プリセットのフォルダーは true、それ以外は null', async () => {});
test('location: プリセットのフォルダーは knownFolder の値、shell 名だけのもの（PC など）は null', async () => {});
test('同じ target は 1 回だけ調べる', async () => {});
```

- [ ] **Step 2: 実行して失敗を確認** — Run: `npx vitest run tests/unit/icons.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装**
  - `icons.ts` の解決順: `iconSourcesFor` の各候補で `shellIcon(name, 64)` → 最初の非 null を PNG の data URL に。全滅なら、パス・exe・lnk の候補に `fileIcon`。URL は `fileIcon(path.join(os.tmpdir(), 'mypanel.url'))`（存在しなくてよい。Windows は拡張子の関連付けのアイコンを返す）
  - `main.ts` の配線: Windows では `shellIcon = shellIconPng`、それ以外は `() => null`。`fileIcon = (p) => app.getFileIcon(p, { size: 'large' }).then(i => i.isEmpty() ? null : i.toDataURL())`。`stat` は `fs.promises.stat`（失敗は null）。`systemRoot = process.env.SystemRoot ?? 'C:\\Windows'`
  - `shellIcon.ts`（koffi、既存 `focusWindow.ts` と同じ読み込み方）: `SHCreateItemFromParsingName(str16, null, &IID_IShellItemImageFactory, out ptr)` → vtable の 4 番目（index 3）`GetImage(this, SIZE{cx,cy} 値渡し, SIIGBF_BIGGERSIZEOK | SIIGBF_ICONONLY, out HBITMAP)` を `koffi.call` → `GetObjectW` で幅・高さ → `GetDIBits`（32bpp、高さを負にして上から下）で BGRA → アルファが乗算済みならそのまま `nativeImage.createFromBitmap(buf, { width, height })` → `toPNG()`。必ず `DeleteObject` と `Release`。COM は Electron の UI スレッドで初期化済み（既存の ShellExecuteW と同じ前提）。IID_IShellItemImageFactory = `{BCC18B79-BA16-442F-80C4-8A59C30C463B}`
- [ ] **Step 4: 実行して通過を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS（`TileView`/`TileDialog` の `getIcon` 呼び出しは `getTileInfo(...).icon` に置き換える。e2e のモックも `getTileInfo` に変える）
- [ ] **Step 5: Commit** — `git commit -m "feat: タイルのアイコンを Windows のシェルから取得する"`

---

### Task 5: 常に表示するウィンドウ（最小化・復帰・常に手前・位置・縮小）

**Files:**
- Create: `src/shared/windowFit.ts`
- Modify: `src/main/panelWindow.ts`, `src/main/main.ts`, `src/main/ipc.ts`, `src/shared/api.ts`, `src/shared/ipc.ts`, `src/preload/preload.ts`
- Delete: `src/main/tray.ts`, `src/main/panelGeometry.ts`, `tests/unit/panelGeometry.test.ts`
- Test: `tests/unit/windowFit.test.ts`（新規）, `tests/electron/smoke.spec.ts`

**Interfaces:**
- Consumes: `Settings.alwaysOnTop`, `Settings.windowPosition`, `HEADER_H` 等（Task 1, 2）
- Produces:
  - `windowFit.ts`: `windowSize(width: number): { width: number; height: number }`、`placeWindow(size, saved: Point | null, workAreas: Box[], fallback: Box): { bounds: Box; zoom: number }`、`keepMainPosition(fromRenderer: Config, main: Config): Config`（settings.windowPosition だけ main の値にする）
  - `PanelApi`: 追加 `minimize(): void`, `close(): void`。削除 `hidePanel`, `setEditing`。`PanelEvent` は `{ type: 'shown' } | { type: 'hidden' }`（hidden = 最小化）。`AppState.visible` は「最小化されていない」
  - `PanelController`: `showAtStartup(focus: boolean)`, `toggle()`, `minimize()`, `restore()`, `apply(settings: Settings)`（常に手前・大きさ）、`onMoved(cb: (p: Point) => void)`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('windowSize: 960 → グリッド 920×690、高さ 168+40+690+40', () => { expect(windowSize(960)).toEqual({ width: 960, height: 938 }); });
test('placeWindow: 保存位置が作業領域内ならそこ、縮小なし', () => {
  expect(placeWindow({ width: 960, height: 938 }, { x: 100, y: 50 }, [{ x: 0, y: 0, width: 1920, height: 1032 }], FB))
    .toEqual({ bounds: { x: 100, y: 50, width: 960, height: 938 }, zoom: 1 });
});
test('placeWindow: 保存位置がどの画面にも入らなければ fallback の中央', () => { /* saved {x: 3000, y: 0}, 1 画面 → 中央 */ });
test('placeWindow: 1280×680 の作業領域では全体を縮小して収める', () => {
  const r = placeWindow({ width: 960, height: 938 }, null, [WA_150], WA_150); // {x:0,y:0,width:1280,height:680}
  expect(r.zoom).toBeCloseTo(680 / 938, 3);
  expect(r.bounds.height).toBeLessThanOrEqual(680); expect(r.bounds.width).toBeLessThanOrEqual(1280);
});
test('placeWindow: 一部だけはみ出す保存位置は内側へ寄せる', () => {});
test('keepMainPosition: 画面側の古い位置で上書きしない', () => {
  const main = withPos({ x: 500, y: 20 }), fromRenderer = withPos({ x: 0, y: 0 }, { panelSize: 1000 });
  expect(keepMainPosition(fromRenderer, main).settings).toEqual({ ...fromRenderer.settings, windowPosition: { x: 500, y: 20 } });
});
```

`tests/electron/smoke.spec.ts`（トレイ・`--hidden` 前提のテストを書き直す）:

```ts
test('起動するとパネルが見え、最小化できる', async () => {
  // app 起動 → win.isVisible() true, isMinimizable() true, isAlwaysOnTop() false
  // renderer から panelApi.minimize() → win.isMinimized() true
  // app.emit('second-instance') → isMinimized() false
});
test('ウィンドウを動かすと位置が保存される', async () => { /* win.setPosition(120, 80) → 少し待って config.json の windowPosition が {x:120,y:80} */ });
test('以前の設定ファイルの通知は最初に見えたときに出る', async () => { /* 既存の壊れた設定のテストを、--startup 起動（showInactive）で通知が toast に出る形に直す */ });
```

- [ ] **Step 2: 実行して失敗を確認** — Run: `npx vitest run tests/unit/windowFit.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装**
  - `createPanelWindow`: `frame: false`, `transparent: false`, `backgroundColor: '#FFFFFF'`, `skipTaskbar: false`, `minimizable: true`, `maximizable: false`, `resizable: false`, `fullscreenable: false`, `alwaysOnTop: settings.alwaysOnTop`, `icon: build/icon.png`, `show: false`
  - 表示: 起動引数 `--startup`（旧 `--hidden` も同じ扱い）なら `showInactive()`、それ以外は `show()+focus()`。`ready-to-show` で `placeWindow` を適用し、`webContents.setZoomFactor(zoom)`
  - `toggle()`: `isMinimized() || !isFocused()` なら `restore(); show(); focus()`、そうでなければ `minimize()`
  - `minimize`/`restore` イベントで `hidden`/`shown` を送る
  - `moved` で 500ms 後に `onMoved`（main で `config.settings.windowPosition` を更新して `store.save`）
  - `applyConfig`: `keepMainPosition` を通してから保存。`setAlwaysOnTop`、`windowSize` が変わればサイズと縮小を適用（位置は保つ）
  - IPC: `panel:minimize`, `panel:close`（`app.quit()`）。トレイと `window-all-closed` の無視を削除（全ウィンドウを閉じたら終了）。`second-instance` は `restore`
  - ログイン項目の引数を `['--startup']` に
- [ ] **Step 4: 実行して通過を確認** — Run: `npx vitest run && npx tsc --noEmit && npm run test:electron` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: パネルを常に表示するウィンドウにし、タスクバーから最小化できるように"`

---

### Task 6: CPU とメモリ

**Files:**
- Create: `src/main/systemStats.ts`
- Modify: `src/shared/api.ts`, `src/shared/ipc.ts`, `src/preload/preload.ts`, `src/main/ipc.ts`, `src/main/main.ts`
- Test: `tests/unit/systemStats.test.ts`（新規）

**Interfaces:**
- Produces:
  - `interface CpuTimes { idle: number; total: number }`、`cpuTimes(cpus: os.CpuInfo[]): CpuTimes`、`cpuPercent(prev: CpuTimes, next: CpuTimes): number | null`（差が 0 なら null、0–100 の整数）
  - `interface SystemStats { cpu: number | null; memUsed: number; memTotal: number }`（バイト）
  - `formatStats(s: SystemStats): string` → `CPU 18% · RAM 11.4 / 32 GB`（GB は 1024³、使用量は小数 1 桁、総量は整数に丸める。cpu が null なら `CPU --%`）。置き場所は `src/shared/tileInfo.ts` ではなく `src/shared/stats.ts`（画面で使う）
  - `PanelApi.getStats(): Promise<SystemStats>`、`IPC.getStats = 'panel:get-stats'`（本体は前回呼び出し時の CpuTimes を覚えて差分を返す）

- [ ] **Step 1: 失敗するテストを書く** — `cpuPercent({idle:100,total:200},{idle:130,total:300}) === 70`、差 0 → null、`formatStats({cpu:18, memUsed:11.4*GB, memTotal:32*GB}) === 'CPU 18% · RAM 11.4 / 32 GB'`、`cpu:null` → `'CPU --% · …'`
- [ ] **Step 2: 実行して失敗を確認** — Run: `npx vitest run tests/unit/systemStats.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装**（`os.cpus()`, `os.totalmem()`, `os.freemem()`）
- [ ] **Step 4: 実行して通過を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: CPU とメモリの使用量を取得"`

---

### Task 7: 見た目の土台（フォント・記号・色・レイアウトの枠）

**Files:**
- Modify: `package.json`（devDependencies 追加）, `scripts/build.mjs`, `src/renderer/index.html`, `src/renderer/styles.css`（作り直し）, `src/renderer/App.tsx`（外枠のレイアウト）, `scripts/make-icon.mjs`, `playwright.config.ts`
- Create: `src/renderer/Sym.tsx`
- Test: `tests/e2e/look.spec.ts`（新規）

**Interfaces:**
- Produces:
  - `Sym({ name, size? }: { name: string; size?: number })` → `<span class="sym" aria-hidden="true">{name}</span>`（リガチャで記号になる）
  - 外枠: `.app` は縦 3 段 `header.header`（高さ `HEADER_H`）/ `main.grid-area`（padding `GRID_PAD`、中に `.panel`）/ `footer.statusbar`（高さ `FOOTER_H`）。高さは `src/shared/types.ts` の定数を `style` で渡す
  - ビルド: `dist/renderer/fonts/*.woff2` と `dist/renderer/fonts.css`（`@font-face` 4 種）。`index.html` は `fonts.css` を先に読む。CSP に `font-src 'self'`
  - `playwright.config.ts` の viewport を `{ width: 960, height: 938 }`

- [ ] **Step 1: 失敗するテストを書く**（`tests/e2e/look.spec.ts`）

```ts
test('同梱のフォントと記号が読み込まれ、外部へ通信しない', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => { if (!r.url().startsWith('file:')) external.push(r.url()); });
  await openPanel(page, { config: defaultConfig() });
  await page.evaluate(() => document.fonts.ready);
  for (const f of ['12px "Instrument Sans"', '12px "Source Code Pro"', '16px "Wix Madefor Display"', '20px "Material Symbols Outlined"'])
    expect(await page.evaluate((f) => document.fonts.check(f), f)).toBe(true);
  expect(external).toEqual([]);
});
test('色の定義どおり: 地は白、グリッドの地は #F9F9F9、タイルの線は #C6C6C6、角は 6px', async ({ page }) => { /* getComputedStyle で確認 */ });
test('上の帯・グリッド・下の帯の高さが定数どおりで、グリッドは 4:3', async ({ page }) => { /* header 168, footer 40, panel width/height = 4/3 ±1px */ });
```

- [ ] **Step 2: 実行して失敗を確認** — Run: `npm run e2e -- tests/e2e/look.spec.ts` / Expected: FAIL
- [ ] **Step 3: 実装**
  - フォントファイル: `@fontsource/instrument-sans/files/instrument-sans-latin-{400,500,600}-normal.woff2`、`@fontsource/wix-madefor-display/files/wix-madefor-display-latin-{600,700}-normal.woff2`、`@fontsource/source-code-pro/files/source-code-pro-latin-500-normal.woff2`、`material-symbols/material-symbols-outlined.woff2`（実際のファイル名は `npm install` 後に `ls` で確認し、違えばそれに合わせる）。`.sym` は `font-family: 'Material Symbols Outlined'; font-feature-settings: 'liga'; font-variation-settings: 'FILL' 0, 'wght' 400`
  - `styles.css`: Global Constraints の CSS 変数で全体を作り直す。既存の `.tile--<color>` 系は削除
  - `make-icon.mjs`: 黒い角丸なしの正方形に白い 3×3 の点（参考のブランドの記号）。256px PNG。
- [ ] **Step 4: 実行して通過を確認** — Run: `npm run e2e -- tests/e2e/look.spec.ts && npx tsc --noEmit` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: モノトーンの見た目の土台とフォント・記号の同梱"`

---

### Task 8: 上の帯・検索・タブ・下の帯・追加

**Files:**
- Create: `src/renderer/Header.tsx`, `src/renderer/StatusBar.tsx`, `src/renderer/statusQueue.ts`
- Modify: `src/renderer/App.tsx`, `src/renderer/Panel.tsx`
- Delete: `src/renderer/Toolbar.tsx`, `src/renderer/Toast.tsx`
- Test: `tests/unit/statusQueue.test.ts`（新規）, `tests/e2e/header.spec.ts`（新規）, 既存の `tests/e2e/*.spec.ts`（`toolbar` の表示位置、`hidePanel`、トーストの同時表示の期待を更新）

**Interfaces:**
- Consumes: `tileKind`, `inCategory`, `matchesQuery`, `firstMatch`, `formatHotkey`（Task 3）、`findAddSpot`（Task 1）、`formatStats`/`getStats`（Task 6）、`minimize`/`close`（Task 5）
- Produces:
  - `statusQueue.ts`: `interface StatusState { current: StatusMsg | null; queue: StatusMsg[]; shownAt: number | null }`、`StatusMsg = { text: string; error: boolean }`、`MIN_SHOW_MS = 4000`、`pushStatus(s, msgs, now, visible)`, `tickStatus(s, now, visible)`（表示中で `MIN_SHOW_MS` 経てば次へ。最後の 1 件は残す。見えていない間は時間を数えない）
  - data-testid: `brand`, `pin-toggle`（aria-pressed）, `open-settings`, `window-minimize`, `window-close`, `search-input`, `edit-toggle`, `add-tile`, `cat-all` / `cat-app` / `cat-system` / `cat-files` / `cat-url`（aria-selected）, `item-count`, `edit-banner`, `toolbar-done`, `toolbar-match`, `toolbar-delete`, `stats`, `toast`（メッセージ。エラーは `data-error="true"`）, `panel-hotkey`
  - タイル要素に `data-dim="true"`（絞り込みで外れたもの）

- [ ] **Step 1: 失敗するテストを書く**

`statusQueue.test.ts`: 2 件を同時に入れると 1 件目が出て、見えている間に 4000ms 経つと 2 件目、2 件目はその後も残る／見えていない間は時間が進まない／新しいメッセージは表示中のものを 4000ms 経つまで押しのけない。

`header.spec.ts`:

```ts
test('種類タブと検索を組み合わせて絞り込み、外れたタイルは薄くなりクリックしても起動しない', async ({ page }) => {
  // タイル: アプリ 1, 設定(SYS) 1, ダウンロード(DIR) 1, URL 1
  // cat-system → SYS 以外が data-dim="true"、item-count は "1 ITEMS"
  // dim のタイルをダブルクリック → launch が呼ばれない
});
test('Ctrl+K で検索欄へ、Enter で一番上の一致を起動、Esc で消して抜ける', async ({ page }) => {});
test('日本語入力の変換確定の Enter と取り消しの Esc では何もしない', async ({ page }) => {
  // search-input で keydown Enter/Escape を isComposing: true で送る → launch なし、値はそのまま
});
test('追加: 空いている 1x1 の場所にグリッドを作って登録ダイアログを開き、キャンセルで消える', async ({ page }) => {});
test('追加: 空きがなければ「空いている場所がありません。配置を編集で場所を空けてください」', async ({ page }) => {});
test('編集モードでドラッグして作ったグリッドも、キャンセルすると消える', async ({ page }) => {});
test('配置を編集: 3 行目が案内に変わり、絞り込みは解除される', async ({ page }) => {});
test('ピン: 押すと settings.alwaysOnTop が保存され、aria-pressed が変わる', async ({ page }) => {});
test('最小化・閉じる・設定のボタンが本体の API を呼ぶ', async ({ page }) => {});
test('下の帯に CPU・メモリとパネル用ホットキー（Ctrl + Alt + Space）が出る', async ({ page }) => {
  // モックの getStats が {cpu:18, memUsed:11.4GB, memTotal:32GB} → stats に 'CPU 18% · RAM 11.4 / 32 GB'
});
test('起動したら「〇〇を起動しました」、失敗は赤で理由', async ({ page }) => {});
```

- [ ] **Step 2: 実行して失敗を確認** — Run: `npx vitest run tests/unit/statusQueue.test.ts && npm run e2e -- tests/e2e/header.spec.ts` / Expected: FAIL
- [ ] **Step 3: 実装**
  - `App` の状態に `query`, `category`, `pendingNewId`（未登録の新規グリッド。キャンセルで削除、保存で解除）、`status`（statusQueue）。`getStats` は 2 秒ごと、`hidden` の間は止める
  - 上の帯の何もない所は `-webkit-app-region: drag`、ボタン・入力欄は `no-drag`
  - Esc の順番: 登録ダイアログ → 設定 → サイズ合わせの途中 → 検索欄（文字があれば消す、空なら抜ける）→ 編集モードの選択解除。通常モードで何もなければ何もしない（以前の「隠す」はなくした）
  - 絞り込みは `tileKind` に `getTileInfo` の `isDir` を使う（Task 9 の TileView と同じキャッシュを共有する `useTileInfo` を `src/renderer/tileInfoCache.ts` に置く）
  - 既存の e2e: `hidePanel` を期待するテストは削除。トーストを 2 件同時に期待するテストは `page.clock` で 4 秒進めて順に確認する形に直す
- [ ] **Step 4: 実行して通過を確認** — Run: `npx vitest run && npm run e2e && npx tsc --noEmit` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: 上の帯（検索・種類タブ・追加・ピン）と下の帯（CPU・メモリ・メッセージ）"`

---

### Task 9: タイルの中身と編集モードのサイズ切り替え

**Files:**
- Create: `src/renderer/tileInfoCache.ts`（Task 8 で作っていればそれを使う）
- Modify: `src/renderer/TileView.tsx`, `src/renderer/Panel.tsx`, `src/renderer/App.tsx`, `src/renderer/styles.css`
- Test: `tests/e2e/tile-view.spec.ts`（新規）, `tests/e2e/edit-tools.spec.ts`

**Interfaces:**
- Consumes: `tileKind`, `subtitle`, `fallbackSymbol`, `formatHotkey`（Task 3）、`applyQuickSize`, `quickSizeOf`（Task 1）
- Produces:
  - `useTileInfo(target: Target | null): TargetInfo | null`
  - `TileView` の data-testid: `tile-icon`（img か `.sym`）, `tile-kind`, `tile-label`（既存）, `tile-sub`, `tile-hotkey`（大きいときだけ）
  - タイル要素の `data-layout`: `icon`（とても小さい）/ `compact` / `normal` / `wide` / `large`。決め方は純粋関数 `tileLayout(w: number, h: number): TileLayout`（目盛り単位。`src/shared/tileInfo.ts` に追加）: `min(w,h) < 8 → icon`、`h < 14 → w >= 2h ? 'wide' : 'compact'`、`w >= 2h → wide`、`w >= 36 && h >= 36 → large`、他 `normal`
  - 選択中のタイルの右上: `quick-1x1` / `quick-2x1` / `quick-2x2`（今の大きさのものに aria-pressed="true"）
  - 編集モードの `.panel` に点の背景（5 目盛りごと、色 `--c-line`）

- [ ] **Step 1: 失敗するテストを書く**

`tileInfo.test.ts` に `tileLayout` の境目のテスト（`(7,20)→icon`, `(20,10)→compact`, `(40,10)→wide`, `(40,20)→wide`, `(20,20)→normal`, `(40,40)→large`）。

`tile-view.spec.ts`:

```ts
test('タイルは本体のアイコン、種類ラベル、名前、補足を出す', async ({ page }) => {
  // getTileInfo モック: icon 'data:image/png;base64,AAAA' → tile-icon の img src、tile-kind 'SYS'、tile-sub 'Win + I'
});
test('アイコンが取れないときは種類の記号（絵文字・頭文字ではない）', async ({ page }) => {
  // icon null → tile-icon が .sym で textContent 'settings' など fallbackSymbol
});
test('2x2 のタイルはホットキーを下の線の下に出す', async ({ page }) => {});
test('マウスを乗せると線が黒くなる', async ({ page }) => {});
```

`edit-tools.spec.ts` に:

```ts
test('1×1 / 2×1 / 2×2 で選んだグリッドの大きさをすぐ変え、保存する', async ({ page }) => {});
test('重なるときは変えず、下の帯に理由を出す', async ({ page }) => {});
```

- [ ] **Step 2: 実行して失敗を確認** — Run: `npx vitest run tests/unit/tileInfo.test.ts && npm run e2e -- tests/e2e/tile-view.spec.ts tests/e2e/edit-tools.spec.ts` / Expected: FAIL
- [ ] **Step 3: 実装**（参考 UI の数値: アイコン枠 36px（large は 44px）、枠の地 `--c-low`・線 `--c-line`・角 4px、名前 14px/600、large の名前は Wix Madefor Display 18px、補足は Source Code Pro 12px `--c-sub`、内側の余白 16px（large 24px））。アイコンの img は `width/height` を CSS で 20px（large 24px）、画素は 64px のものを縮小
- [ ] **Step 4: 実行して通過を確認** — Run: `npx vitest run && npm run e2e && npx tsc --noEmit` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: タイルの中身を参考 UI の形にし、1×1・2×1・2×2 の切り替えを追加"`

---

### Task 10: 登録ダイアログと設定ダイアログの作り直し

**Files:**
- Modify: `src/renderer/TileDialog.tsx`, `src/renderer/SettingsDialog.tsx`, `src/renderer/styles.css`
- Test: `tests/e2e/tile-dialog.spec.ts`, `tests/e2e/settings.spec.ts`

**Interfaces:**
- Consumes: `useTileInfo`（Task 9）、`PANEL_MIN`/`PANEL_MAX`（Task 2）
- Produces: data-testid 追加 `dialog-title`, `dialog-close`。プリセット一覧・アプリ一覧の各項目に `item-icon`。設定の `settings-size` は横幅（step 20、`PANEL_MIN`〜`PANEL_MAX`）。`settings-hide-on-blur` / `settings-hide-after-launch` は削除済み（Task 2）

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('新規は「グリッドに追加」、既存は「グリッドを編集」、× で閉じる', async ({ page }) => {});
test('プリセット一覧とアプリ一覧に Windows のアイコン（取れなければ記号）を出す', async ({ page }) => {});
test('種類の切り替えは上の帯のタブと同じ見た目（選択中は黒地）', async ({ page }) => { /* tab-system の背景が rgb(0,0,0) */ });
test('設定: 大きさは横幅で 720〜1600、隠す設定はない', async ({ page }) => {});
test('ダイアログの後ろは黒 40% の幕、ダイアログは角 12px', async ({ page }) => {});
```

- [ ] **Step 2: 実行して失敗を確認** — Run: `npm run e2e -- tests/e2e/tile-dialog.spec.ts tests/e2e/settings.spec.ts` / Expected: FAIL（新しいテスト）
- [ ] **Step 3: 実装**（ボタン: キャンセルは白地に線、保存は黒。入力欄は白地・`--c-line`・角 4px・フォーカスで線が黒）
- [ ] **Step 4: 実行して通過を確認** — Run: `npm run e2e && npx tsc --noEmit` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: 登録ダイアログと設定ダイアログを新しい見た目に"`

---

### Task 11: 仕上げ（見比べ・Electron での確認・ビルド・README）

**Files:**
- Modify: `README.md`, `tests/electron/smoke.spec.ts`, `package.json`（build.files にフォントが入ることの確認のみ）
- Create: `docs/screenshots/redesign-*.png`（README から参照）

- [ ] **Step 1: Electron で全体を動かすテストを追加**（`smoke.spec.ts`）: 起動 → 上の帯・下の帯が見える、`stats` に `CPU` を含む文字が 3 秒以内に出る、タイルの `tile-kind` が出る、最小化 → 復帰
- [ ] **Step 2: 実行** — Run: `npm run test:electron` / Expected: PASS
- [ ] **Step 3: 見比べ** — 参考 UI（`/tmp/claude-0/s/698631429061/scratchpad/ref/ref.png`）と、同じ構成の配置（2×2 のアプリ、2×1 のフォルダー、1×1 を 8 つ程度）にしたマイパネルのスクリーンショットを並べ、色・余白・線・文字の差を直す。通常・編集モード・登録ダイアログの 3 枚を `docs/screenshots/` に保存（deviceScaleFactor 2）
- [ ] **Step 4: Windows 版のビルド** — Run: `npm run dist:win` / Expected: `release/MyPanel-0.1.0-win.zip` ができ、中の `resources/app.asar` に `dist/renderer/fonts/*.woff2` が入っている（`npx asar list` で確認）
- [ ] **Step 5: README** — 使い方（常に表示、最小化、ピン、検索、種類タブ、追加、1×1 など）と Windows での確認項目（アイコンが Explorer と同じか、ストアアプリ・フォルダー・ショートカット・URL のアイコン、タスクバーからの最小化、ログイン時の表示、150% 表示での縮小、複数モニターでの位置）を書き直す
- [ ] **Step 6: 全体の確認** — Run: `npx tsc --noEmit && npx vitest run && npm run e2e && npm run test:electron` / Expected: すべて PASS
- [ ] **Step 7: Commit** — `git commit -m "docs: 新しい見た目の説明とスクリーンショット、Windows での確認項目"`
