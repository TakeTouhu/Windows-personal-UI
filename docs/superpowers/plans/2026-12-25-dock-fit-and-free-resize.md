# 貼り付けたアプリを収める・パネルの縦横を自由に 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 貼り付けた窓がグリッドとパネルからはみ出さないよう、グリッドをアプリの最小の大きさまで広げる。パネルを縦横自由にドラッグで変えられるようにする。

**Architecture:** パネルの大きさを幅と高さの 2 つにし、グリッドの目盛りを横と縦で別々に計算する。DockManager が貼り付け時にアプリの最小の大きさを測って本体に知らせ、本体（main.ts）が配置の計算（layout.ts の `growToFit`）でグリッドを広げて保存し、画面に送る。入らなければそのグリッドは「入りきりません」。

**Tech Stack:** Electron 45, TypeScript, Preact, vitest, Playwright, koffi

**Spec:** docs/superpowers/specs/2026-12-25-dock-fit-and-free-resize-design.md

## Global Constraints
- 幅 720〜2560px（`PANEL_MIN`/`PANEL_MAX`）、高さ 480〜1600px（`PANEL_MIN_H`/`PANEL_MAX_H`）
- グリッドは 80×60 目盛りのまま（`GRID_W`/`GRID_H`）。タイルの内側の余白 `TILE_INSET` 8px
- 以前の設定ファイル（`panelHeight` なし、`dock.min` なし）を読んでも配置そのまま、「直しました」を出さない
- 文言: 「入りきりません」「パネルを広げるか、まわりを空けてください」「アプリの最小の大きさより小さくできません」
- コミットは日本語、末尾に Co-Authored-By と Claude-Session の 2 行

## Review Focus
1. 以前の config.json（`panelHeight` なし）→ 今と同じ見た目の高さで開く、修復の通知なし → Task 1 にテスト
2. 画面が古い（小さいままの）配置を保存 → 本体がすぐ広げ直し、`dock.min` も消えない → Task 4 にテスト
3. 広げる場所がない・パネルを小さくして入らなくなった → 窓は隠したまま「入りきりません」。広げられるようになったら自動で戻る → Task 3・4 にテスト
4. 縮小表示（zoom < 1）や DPI 150% → 最小の大きさの CSS px 換算が正しい → Task 3 にテスト
5. 横長・縦長のパネルで、ドラッグでグリッドを作る・動かすときの目盛り換算が正しい → Task 5 にテスト

---

### Task 1: パネルの大きさを幅と高さに・縦横自由のドラッグ
**Files:** `src/shared/types.ts`, `src/shared/config.ts`, `src/shared/windowFit.ts`, `src/shared/dockGeometry.ts`, `src/shared/api.ts`, `src/main/panelWindow.ts`, `src/main/main.ts`, `src/renderer/App.tsx`, `src/renderer/SettingsDialog.tsx`, `src/renderer/styles.css`, `src/renderer/Panel.tsx`; tests `tests/unit/{config,windowFit,panelController,dockGeometry}.test.ts`, `tests/e2e/{settings,panel}.spec.ts`
**Interfaces (Produces):**
- `Settings.panelHeight: number`、`PANEL_MAX = 2560`, `PANEL_MIN_H = 480`, `PANEL_MAX_H = 1600`
- `windowSize(width, height)` は `{width, height}` を返す（高さはそのまま）。`legacyHeight(width)` = 以前の 4:3 の高さ
- `resizeFree(next, edge, cur, workArea): { bounds, size: {width, height}, zoom }`（`resizeToRatio` を置き換え）
- `gridUnits(cssWidth, cssHeight): { ux, uy }`、`dockRect(tile, win, zoom)` は横 ux・縦 uy で計算
- `PanelEvent` `{ type: 'panel-size'; panelSize; panelHeight }`、`onResized(cb({ panelSize, panelHeight, position }))`
- [ ] テスト: `panelHeight` なしの設定 → `legacyHeight(panelSize)`、修復 0。範囲外は丸める（修復 1）
- [ ] テスト: `resizeFree` 右辺は幅だけ、下辺は高さだけ、左上角は右下を固定、最小・最大で止まる、作業領域の内側へ寄せる、等倍で入れば zoom 1
- [ ] テスト: `dockRect` が横長パネル（1600×700）で縦横別の目盛りになる
- [ ] テスト（e2e）: 設定に「幅」「高さ」のスライダー、`panel-size` イベントで両方が変わる。横長パネルでドラッグしてできるグリッドの目盛りが正しい
- [ ] 実装、`.panel` の `aspect-ratio` をやめて領域いっぱい、`toUnits` を横縦別に
- [ ] tsc・vitest・e2e、コミット「feat: パネルの大きさを縦横自由に」

### Task 2: グリッドを広げる計算
**Files:** `src/shared/layout.ts`; test `tests/unit/layout.test.ts`
**Interfaces (Produces):**
- `minUnits(min: {width, height}, u: {ux, uy}): { w: number; h: number }` = `ceil((min + 2*TILE_INSET) / u)`
- `growToFit(tiles, id, w, h): Rect | null` — 小さくはしない（今の w/h と大きい方）。右下へ広げる → 入らなければ同じ大きさの空き場所で元の左上にいちばん近い所 → なければ null
- [ ] テスト: 右下へ広げる／右に隣があるので左へずらす／どこにも入らない→null／すでに十分→同じ Rect
- [ ] 実装、コミット「feat: グリッドをアプリの大きさまで広げる計算」

### Task 3: 最小の大きさを測り、入らないときは隠す
**Files:** `src/shared/types.ts`（`DockPrefs.min?: {width, height}`、`DockState` に `'nospace'`）, `src/shared/config.ts`, `src/shared/windowFit.ts`（`keepMainOwned` が `dock.min` も本体の値に）, `src/main/dock.ts`, `tests/unit/dockFakes.ts`, `tests/unit/dock.test.ts`, `tests/unit/dockWindow.win.test.ts`
**Interfaces (Produces):**
- `DockDeps.setMin(tileId, min: {width, height})`（CSS px）。`DockDeps.toScreen` で DIP→px の倍率を求め、px ÷ 倍率 ÷ zoom で CSS px
- 貼り付け時（`attach`）に `place(h, {x: want.x, y: want.y, width: 1, height: 1})` → `frame(h)` で最小の見える枠を測る。測れたら `setMin`
- `placeSlot` は、グリッドの見た目が `tile.dock.min`（または測った値）より小さければ置かずに `minimize`、状態 `'nospace'`。大きくなったら置く
- [ ] テスト: 貼り付けで最小を測って `setMin`（zoom 1・zoom 0.5・倍率 1.5）／最小より小さいグリッドは置かずに隠して nospace／タイルが広がったら貼り付く／測れないときは従来どおり置く
- [ ] Windows のテスト: メモ帳を 1×1 に置くと 1 より大きい最小の大きさになる
- [ ] 実装、コミット「feat: 貼り付けるアプリの最小の大きさを測る」

### Task 4: 本体でグリッドを広げて保存し、画面に送る
**Files:** `src/main/main.ts`, `src/main/dockFit.ts`（新規）, `src/shared/api.ts`（`{ type: 'tiles'; tiles: Tile[] }`）; test `tests/unit/dockFit.test.ts`
**Interfaces (Produces):**
- `fitDockTiles(config, gridCss: {width, height}): { config, changed: boolean }` — `dock.min` のあるグリッドを `growToFit` で広げる（入らなければそのまま）
- main: 設定の保存・パネルの大きさの変化・`setMin` のたびに `fitDockTiles` → 変われば保存して `tiles` を送り、`dock.update`（`setMin` からは `setImmediate` で）
- [ ] テスト: 古い小さい配置で保存しても広がる／`dock.min` が画面の保存で消えない／パネルを小さくすると広がる／入らなければ変えない
- [ ] 実装、コミット「feat: 本体がグリッドを広げて保存する」

### Task 5: 画面: 小さくできない・入りきりません・配置の更新
**Files:** `src/renderer/App.tsx`, `src/renderer/Panel.tsx`, `src/renderer/TileView.tsx`, `src/renderer/styles.css`; test `tests/e2e/dock-tiles.spec.ts`
- [ ] テスト: `tiles` イベントで配置が変わる／`dock.min` のグリッドはドラッグ・1×1・サイズを合わせるで最小より小さくならず、下の帯に「アプリの最小の大きさより小さくできません」／`nospace` で「入りきりません」と補足
- [ ] 実装、コミット「feat: 画面で最小の大きさを守る」

### Task 6: 仕上げ
- [ ] README（大きさの変え方、はみ出さない仕組み、Windows で確認すること）、スクリーンショット更新
- [ ] tsc・vitest・e2e・electron・`npm run dist:win`、push、Windows CI を確認
