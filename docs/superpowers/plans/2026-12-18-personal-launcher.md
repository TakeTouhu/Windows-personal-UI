# マイパネル（自分専用ランチャーパネル） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** タスクトレイに常駐し、ホットキーで正方形パネルを呼び出して、自由に配置したグリッドから Windows の機能・アプリ・ファイル・URL を起動できる Electron アプリを作る。

**Architecture:** 画面と本体で共有する純粋ロジック（`src/shared/`）を単体テストで固め、Electron 本体（`src/main/`）は Windows 依存部分を注入可能な小さな関数に分ける。画面（`src/renderer/`, Preact）は preload が公開する `PanelApi` だけに依存し、ブラウザ自動テストではこの API をモックする。

**Tech Stack:** Node 22, TypeScript (strict), Electron 45.x, Preact 11.x (TSX, automatic runtime), esbuild 0.28.x, vitest 5.x, @playwright/test **1.63.0**（環境のブラウザに合わせて固定）, koffi 3.x（Win32 呼び出し）, electron-builder 26.x

**Spec:** `docs/superpowers/specs/2026-12-18-personal-launcher-design.md`

## Global Constraints

- 対象 OS: Windows 10/11。管理者権限不要。開発・テストは Linux（xvfb あり）
- 画面の文言はすべて日本語。表示名: `マイパネル`。productName: `MyPanel`。appId: `com.mypanel.launcher`
- 座標: `GRID = 60`（60×60 目盛り、整数）、`MIN_TILE = 3`、`SNAP_UNITS = 2`
- パネル: 既定 600px、`PANEL_MIN = 360`、`PANEL_MAX = 1000`、常に正方形
- パネル用ホットキー既定: `Control+Alt+Space`
- グリッドの色: `slate, blue, teal, green, amber, orange, red, purple`（既定 `slate`）
- グリッドの呼び出し方: `double`（既定）/ `single`
- Electron セキュリティ: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`。画面は `window.panelApi` 以外に本体へアクセスしない
- 画面の配置は CSS のパーセント指定（`left = x / GRID * 100%` 等）で、パネルの大きさに依存しない
- シャットダウン・再起動など誤クリックで危険なプリセットは入れない
- テスト用 data-testid は本計画に書いた名前を使う

## Review Focus

1. **日本語・空白を含むパス**（`C:\Users\山田\My Docs\メモ 1.txt`、引数 `"--profile=a b"`）→ そのまま正しく開く。→ Task 5 にテスト
2. **壊れた／手で編集された／新しすぎる設定ファイル**→ 起動でき、元ファイルは退避され、読み込み（インポート）失敗時は今の配置が消えない。→ Task 4, Task 12 にテスト
3. **ホットキーの衝突**（他アプリが使用中、グリッド同士やパネル用と重複）→ 失敗したものだけ通知し、他は有効。→ Task 3, Task 11 にテスト
4. **編集モードの誤操作**（空き場所のクリックだけ、最小未満のドラッグ、パネル外で指を離す）→ ゴミのグリッドができない、操作が固まらない。→ Task 9 にテスト
5. **パネルの大きさ変更後**（360px にしても）→ 配置は比率を保ち、はみ出さない。→ Task 7 にテスト

---

## File Structure

```
package.json / tsconfig.json / vitest.config.ts / playwright.config.ts / playwright.electron.config.ts
scripts/build.mjs            esbuild で main / preload / renderer を dist/ へ
scripts/make-icon.mjs        build/icon.png（256px）を生成
src/shared/types.ts          型と定数
src/shared/layout.ts         矩形計算・重なり・吸着・サイズ合わせ・空き探索
src/shared/presets.ts        Windows の機能プリセット
src/shared/config.ts         既定設定・設定の検証
src/shared/url.ts            起動可能な URL の判定
src/shared/accelerator.ts    キー入力 → Electron アクセラレータ文字列
src/shared/api.ts            PanelApi（preload が公開する API）の型
src/shared/ipc.ts            IPC チャンネル名
src/main/store.ts            設定ファイルの読み書き
src/main/launcher.ts         起動の振り分け
src/main/hotkeys.ts          グローバルホットキー登録
src/main/win/installedApps.ts インストール済みアプリ一覧
src/main/win/focusWindow.ts  起動済みウィンドウを前面へ（koffi）
src/main/icons.ts            アイコン取得
src/main/panelWindow.ts      パネルウィンドウの表示制御
src/main/tray.ts             タスクトレイ
src/main/ipc.ts              IPC ハンドラ
src/main/main.ts             エントリ
src/preload/preload.ts       window.panelApi
src/renderer/index.html, styles.css, main.tsx, api.ts
src/renderer/App.tsx         状態とモード
src/renderer/Panel.tsx       グリッド描画とポインタ操作
src/renderer/TileView.tsx    グリッド 1 つの表示
src/renderer/Toolbar.tsx     編集ツールバー
src/renderer/Toast.tsx       短いメッセージ
src/renderer/TileDialog.tsx  登録ダイアログ
src/renderer/HotkeyInput.tsx ホットキー記録欄
src/renderer/SettingsDialog.tsx 設定
tests/unit/*.test.ts         vitest
tests/e2e/fixtures.ts, *.spec.ts   画面（モック API）
tests/electron/smoke.spec.ts       Electron 起動確認（xvfb）
.github/workflows/build-windows.yml
README.md
```

---

### Task 1: 土台・型・レイアウト計算

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`（`node_modules/ dist/ release/ test-results/ playwright-report/`）
- Create: `src/shared/types.ts`, `src/shared/layout.ts`
- Test: `tests/unit/layout.test.ts`

**Interfaces:**
- Produces（`types.ts`）:
  ```ts
  export const GRID = 60, MIN_TILE = 3, SNAP_UNITS = 2, PANEL_MIN = 360, PANEL_MAX = 1000;
  export interface Point { x: number; y: number }
  export interface Rect { x: number; y: number; w: number; h: number }
  export type Target =
    | { kind: 'app'; appId: string; name: string; lnkPath?: string; exePath?: string }
    | { kind: 'system'; presetId: string }
    | { kind: 'path'; path: string; args?: string }
    | { kind: 'url'; url: string };
  export const TILE_COLORS = ['slate','blue','teal','green','amber','orange','red','purple'] as const;
  export type TileColor = (typeof TILE_COLORS)[number];
  export type Trigger = 'double' | 'single';
  export interface Tile extends Rect { id: string; label: string; color: TileColor; trigger: Trigger; hotkey: string | null; target: Target | null }
  export interface Settings { panelHotkey: string; panelSize: number; hideOnBlur: boolean; hideAfterLaunch: boolean; launchAtLogin: boolean }
  export interface Config { version: 1; settings: Settings; tiles: Tile[] }
  export const DEFAULT_SETTINGS: Settings; // { 'Control+Alt+Space', 600, true, true, false }
  export interface HotkeyStatus { panel: boolean; failedTileIds: string[] }
  export type LaunchResult = { ok: true; focused: boolean } | { ok: false; error: string };
  export interface InstalledApp { name: string; appId: string; lnkPath?: string; exePath?: string }
  ```
- Produces（`layout.ts`）:
  ```ts
  export interface Guide { axis: 'x' | 'y'; pos: number }      // x: 縦線の x 座標, y: 横線の y 座標（目盛り）
  export interface SnapResult { rect: Rect; guides: Guide[] }
  export interface ResizeEdges { left?: boolean; right?: boolean; top?: boolean; bottom?: boolean }
  export type MatchMode = 'both' | 'width' | 'height';
  export type MatchResult = { ok: true; rect: Rect } | { ok: false; reason: 'overlap' | 'out-of-bounds' };
  export function overlaps(a: Rect, b: Rect): boolean;
  export function inBounds(r: Rect): boolean;
  export function canPlace(r: Rect, tiles: Tile[], ignoreId?: string): boolean;
  export function rectFromPoints(a: Point, b: Point): Rect;
  export function moveRect(start: Rect, dx: number, dy: number): Rect;
  export function applyResize(start: Rect, edges: ResizeEdges, dx: number, dy: number): Rect;
  export function snapMove(r: Rect, others: Rect[], threshold?: number): SnapResult;
  export function snapResize(r: Rect, edges: ResizeEdges, others: Rect[], threshold?: number): SnapResult;
  export function matchSize(target: Tile, ref: Rect, mode: MatchMode, tiles: Tile[]): MatchResult;
  export function findFreeSpot(w: number, h: number, tiles: Tile[], prefer?: Point): Rect | null;
  ```

- [ ] **Step 1: 土台を作る**

`package.json`: `"name": "mypanel"`, `"private": true`, `"main": "dist/main.js"`, `"type": "commonjs"`。scripts: `"typecheck": "tsc --noEmit"`, `"test": "vitest run"`。devDependencies: `typescript`, `vitest`, `@types/node`。`tsconfig.json`: `strict`, `target ES2022`, `module ESNext`, `moduleResolution Bundler`, `jsx react-jsx`, `jsxImportSource preact`, `noEmit`, `include ["src", "tests", "*.ts"]`。`vitest.config.ts`: `include: ['tests/unit/**/*.test.ts']`, `environment: 'node'`。`npm install` を実行。

- [ ] **Step 2: 失敗するテストを書く**（`tests/unit/layout.test.ts`、`t(...)` は既定値を埋めた Tile を作る小さなヘルパ）

```ts
test('overlaps: touching edges do not overlap', () => {
  expect(overlaps({x:0,y:0,w:10,h:10},{x:10,y:0,w:10,h:10})).toBe(false);
  expect(overlaps({x:0,y:0,w:10,h:10},{x:9,y:9,w:5,h:5})).toBe(true);
});
test('inBounds: integer, >= MIN_TILE, inside GRID', () => {
  expect(inBounds({x:50,y:0,w:10,h:10})).toBe(true);
  expect(inBounds({x:51,y:0,w:10,h:10})).toBe(false);
  expect(inBounds({x:0,y:0,w:2,h:10})).toBe(false);
  expect(inBounds({x:0.5,y:0,w:10,h:10})).toBe(false);
});
test('canPlace ignores the tile being moved', () => {
  const tiles = [t({id:'a',x:0,y:0,w:10,h:10})];
  expect(canPlace({x:5,y:0,w:10,h:10}, tiles)).toBe(false);
  expect(canPlace({x:5,y:0,w:10,h:10}, tiles, 'a')).toBe(true);
});
test('rectFromPoints floors the min corner, ceils the max corner, any drag direction', () => {
  expect(rectFromPoints({x:22,y:20},{x:10,y:10})).toEqual({x:10,y:10,w:12,h:10});
  expect(rectFromPoints({x:5.4,y:2.2},{x:1.1,y:8.9})).toEqual({x:1,y:2,w:5,h:7});
  expect(rectFromPoints({x:-5,y:58},{x:3,y:70})).toEqual({x:0,y:58,w:3,h:2}); // clamped to [0, GRID]
});
test('moveRect keeps size and clamps into the panel', () => {
  expect(moveRect({x:55,y:0,w:10,h:10}, 0, 0)).toEqual({x:50,y:0,w:10,h:10});
  expect(moveRect({x:5,y:5,w:10,h:10}, -9, 3)).toEqual({x:0,y:8,w:10,h:10});
});
test('applyResize moves only the grabbed edges and keeps MIN_TILE', () => {
  expect(applyResize({x:10,y:10,w:5,h:5},{left:true},-3,0)).toEqual({x:7,y:10,w:8,h:5});
  expect(applyResize({x:10,y:10,w:5,h:5},{right:true},-10,0)).toEqual({x:10,y:10,w:3,h:5});
  expect(applyResize({x:10,y:10,w:5,h:5},{bottom:true},0,100)).toEqual({x:10,y:10,w:5,h:50});
});
test('snapMove aligns to a neighbour edge within threshold and reports a guide', () => {
  const r = snapMove({x:31,y:5,w:8,h:8},[{x:20,y:20,w:10,h:10}], 2);
  expect(r.rect).toEqual({x:30,y:5,w:8,h:8});
  expect(r.guides).toEqual([{axis:'x',pos:30}]);
});
test('snapMove snaps to panel edges', () => {
  expect(snapMove({x:1,y:58-10,w:10,h:10},[],2).rect).toEqual({x:0,y:50,w:10,h:10});
});
test('snapResize matches a neighbour width', () => {
  const r = snapResize({x:0,y:0,w:14,h:10},{right:true},[{x:30,y:20,w:15,h:10}],2);
  expect(r.rect.w).toBe(15);
  expect(r.guides).toContainEqual({axis:'x',pos:15});
});
test('matchSize keeps top-left and refuses overlap / out of bounds', () => {
  const a = t({id:'a',x:0,y:0,w:5,h:5});
  expect(matchSize(a,{x:0,y:20,w:10,h:8},'both',[a])).toEqual({ok:true,rect:{x:0,y:0,w:10,h:8}});
  expect(matchSize(a,{x:0,y:20,w:10,h:8},'width',[a])).toEqual({ok:true,rect:{x:0,y:0,w:10,h:5}});
  expect(matchSize(a,{x:0,y:20,w:10,h:8},'both',[a,t({id:'b',x:6,y:0,w:5,h:5})])).toEqual({ok:false,reason:'overlap'});
  expect(matchSize(t({id:'c',x:55,y:0,w:5,h:5}),{x:0,y:0,w:10,h:10},'both',[])).toEqual({ok:false,reason:'out-of-bounds'});
});
test('findFreeSpot prefers the given point, else scans rows top-left first', () => {
  const tiles = [t({id:'a',x:0,y:0,w:10,h:10})];
  expect(findFreeSpot(6,6,tiles,{x:30,y:30})).toEqual({x:30,y:30,w:6,h:6});
  expect(findFreeSpot(6,6,tiles,{x:2,y:2})).toEqual({x:10,y:0,w:6,h:6});
  expect(findFreeSpot(61,6,tiles)).toBeNull();
});
```

- [ ] **Step 3: 失敗を確認** — Run: `npx vitest run tests/unit/layout.test.ts` / Expected: FAIL（モジュールが無い）

- [ ] **Step 4: `types.ts` と `layout.ts` を実装**

吸着の決め方（テストだけでは決まらない部分）:
- `snapMove`: x の候補 = 各 other の `x`, `x+w`, `x-r.w`, `x+w-r.w` と `0`, `GRID-r.w`。現在の `r.x` との差が `threshold` 以下で最も近い候補を採用（同差なら先に見つかったもの）。ガイドの `pos` は揃った線の座標（候補が `x-r.w` 系なら `r.x+r.w` 側の線）。パネル端（0 / GRID）へのスナップはガイドを出さない。y も同様。最後に `moveRect(…,0,0)` でクランプ。
- `snapResize`: 動かした辺ごとに、候補 = 各 other の辺（`x`, `x+w`）と、固定辺から other の幅（高さ）だけ離れた位置。採用した辺の位置にガイドを出す。`MIN_TILE` と範囲を守る。
- `findFreeSpot`: `prefer` があれば `moveRect` でクランプした位置を最初に試し、置けなければ y=0..GRID-h, x=0..GRID-w の順に最初に `canPlace` できる位置。

- [ ] **Step 5: 成功を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS, 型エラーなし

- [ ] **Step 6: Commit** — `git add -A && git commit -m "feat: レイアウト計算と共通型"`

---

### Task 2: プリセット・既定設定・設定の検証・URL 判定

**Files:**
- Create: `src/shared/presets.ts`, `src/shared/url.ts`, `src/shared/config.ts`
- Test: `tests/unit/config.test.ts`, `tests/unit/presets.test.ts`

**Interfaces:**
- Consumes: Task 1 の型、`inBounds`, `overlaps`
- Produces:
  ```ts
  // presets.ts
  export type Command = { type: 'uri'; uri: string } | { type: 'exec'; file: string; args: string[] };
  export type PresetCategory = '設定' | '管理ツール' | 'フォルダ' | 'ツール' | '操作';
  export interface Preset { id: string; label: string; glyph: string; category: PresetCategory; command: Command }
  export const PRESETS: Preset[];
  export function findPreset(id: string): Preset | undefined;
  // url.ts
  export function isLaunchableUrl(url: string): boolean;
  // config.ts
  export type ParseResult = { ok: true; config: Config; dropped: number } | { ok: false; error: string };
  export function defaultConfig(): Config;
  export function parseConfig(raw: unknown): ParseResult;
  ```

- [ ] **Step 1: 失敗するテストを書く**

```ts
// presets.test.ts
test('preset ids are unique and default-config presets exist', () => {
  expect(new Set(PRESETS.map(p => p.id)).size).toBe(PRESETS.length);
  for (const id of ['settings-home','explorer','downloads','calc','taskmgr']) expect(findPreset(id)).toBeDefined();
});
test('no dangerous presets', () => {
  const text = JSON.stringify(PRESETS);
  expect(text).not.toMatch(/shutdown|logoff|restart/i);
});
// config.test.ts
test('isLaunchableUrl', () => {
  for (const u of ['https://example.com','http://a.b','ms-settings:display','mailto:a@b.c']) expect(isLaunchableUrl(u)).toBe(true);
  for (const u of ['javascript:alert(1)','data:text/html,x','file:///C:/x','vbscript:x','example.com','']) expect(isLaunchableUrl(u)).toBe(false);
});
test('default config round-trips with five sample tiles', () => {
  const r = parseConfig(JSON.parse(JSON.stringify(defaultConfig())));
  expect(r).toEqual({ ok: true, config: defaultConfig(), dropped: 0 });
  expect(defaultConfig().tiles).toHaveLength(5);
});
test('rejects non-object and unsupported version', () => {
  expect(parseConfig(42)).toEqual({ ok: false, error: '設定の形式が正しくありません' });
  expect(parseConfig({ version: 2, settings: {}, tiles: [] })).toEqual({ ok: false, error: '対応していないバージョンです（2）' });
});
test('repairs settings field by field', () => {
  const r = parseConfig({ version: 1, settings: { panelSize: 5000, hideOnBlur: 'yes', panelHotkey: 'Control+Alt+P' }, tiles: [] });
  expect(r.ok && r.config.settings).toEqual({ ...DEFAULT_SETTINGS, panelSize: 1000, panelHotkey: 'Control+Alt+P' });
});
test('drops structurally invalid or overlapping tiles, repairs soft fields', () => {
  const base = { label: 'x', color: 'slate', trigger: 'double', hotkey: null, target: null };
  const r = parseConfig({ version: 1, settings: {}, tiles: [
    { ...base, id: 'a', x: 0, y: 0, w: 10, h: 10, color: 'pink' },
    { ...base, id: 'b', x: 5, y: 5, w: 10, h: 10 },              // overlaps a → dropped
    { ...base, id: 'c', x: 0, y: 20, w: 1, h: 10 },              // too small → dropped
    { ...base, id: 'a', x: 30, y: 30, w: 5, h: 5 },              // duplicate id → dropped
    { ...base, id: 'd', x: 20, y: 0, w: 5, h: 5, target: { kind: 'system', presetId: 'nope' } },
  ]});
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  expect(r.dropped).toBe(3);
  expect(r.config.tiles.map(t => t.id)).toEqual(['a','d']);
  expect(r.config.tiles[0].color).toBe('slate');
  expect(r.config.tiles[1].target).toBeNull();
});
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/unit/config.test.ts tests/unit/presets.test.ts` / Expected: FAIL

- [ ] **Step 3: 実装**

`isLaunchableUrl`: `/^[a-z][a-z0-9+.-]*:/i` に一致し、スキームが `javascript, data, file, vbscript, about, blob` 以外。

`parseConfig` の規則: オブジェクトでなければ失敗、`version !== 1` なら失敗。settings は項目ごとに型が合わなければ既定値、`panelSize` は丸めて `[PANEL_MIN, PANEL_MAX]` にクランプ。tiles が配列でなければ `[]`。グリッドは「id が空でない文字列で未使用・座標が `inBounds`・先に採用したグリッドと重ならない」を満たさなければ捨てて `dropped` に数える。`label` は文字列でなければ `''`、`color`/`trigger` は不正なら既定、`hotkey` は文字列か null、`target` は種類ごとの必須文字列が空でない・`system` は `findPreset` で存在・`url` は `isLaunchableUrl` を満たさなければ `null`。

`defaultConfig()` のサンプル（id `sample-1`〜`sample-5`, trigger `double`, hotkey `null`）:

| id | label | preset | rect (x,y,w,h) | color |
|---|---|---|---|---|
| sample-1 | 設定 | settings-home | 2,2,18,18 | blue |
| sample-2 | エクスプローラー | explorer | 21,2,18,18 | amber |
| sample-3 | ダウンロード | downloads | 40,2,18,18 | green |
| sample-4 | 電卓 | calc | 2,21,18,18 | slate |
| sample-5 | タスクマネージャー | taskmgr | 21,21,18,18 | red |

`PRESETS`（id / label / glyph / command）:
- 設定: `settings-home` 設定 ⚙️ `ms-settings:`、`settings-display` ディスプレイ 🖥️ `ms-settings:display`、`settings-sound` サウンド 🔊 `ms-settings:sound`、`settings-notifications` 通知 🔔 `ms-settings:notifications`、`settings-power` 電源 🔋 `ms-settings:powersleep`、`settings-bluetooth` Bluetooth 📶 `ms-settings:bluetooth`、`settings-wifi` Wi-Fi 📡 `ms-settings:network-wifi`、`settings-network` ネットワーク 🌐 `ms-settings:network-status`、`settings-personalize` 背景 🎨 `ms-settings:personalization-background`、`settings-apps` アプリ 📦 `ms-settings:appsfeatures`、`settings-default-apps` 既定のアプリ ✅ `ms-settings:defaultapps`、`settings-update` Windows Update 🔄 `ms-settings:windowsupdate`、`settings-storage` ストレージ 💽 `ms-settings:storagesense`、`settings-mouse` マウス 🖱️ `ms-settings:mousetouchpad`、`settings-language` 言語 🈁 `ms-settings:regionlanguage`、`settings-time` 日付と時刻 🕒 `ms-settings:dateandtime`、`settings-printers` プリンター 🖨️ `ms-settings:printers`、`settings-about` バージョン情報 ℹ️ `ms-settings:about`
- 管理ツール（exec）: `control` コントロールパネル 🧰 `control.exe []`、`devmgmt` デバイスマネージャー 🔌 `mmc.exe ['devmgmt.msc']`、`taskmgr` タスクマネージャー 📊 `taskmgr.exe []`、`services` サービス ⚙️ `mmc.exe ['services.msc']`、`diskmgmt` ディスクの管理 💾 `mmc.exe ['diskmgmt.msc']`、`eventvwr` イベントビューアー 📜 `mmc.exe ['eventvwr.msc']`、`sysdm` システムのプロパティ 🖥️ `control.exe ['sysdm.cpl']`、`ncpa` ネットワーク接続 🔗 `control.exe ['ncpa.cpl']`、`appwiz` プログラムと機能 🗂️ `control.exe ['appwiz.cpl']`、`regedit` レジストリエディター 🗝️ `regedit.exe []`、`cmd` コマンドプロンプト ⌨️ `cmd.exe []`、`powershell` PowerShell 🐚 `powershell.exe []`、`terminal` ターミナル 🪟 `wt.exe []`
- フォルダ（exec `explorer.exe`）: `explorer` エクスプローラー 📁 `[]`、`this-pc` PC 💻 `['shell:MyComputerFolder']`、`downloads` ダウンロード ⬇️ `['shell:Downloads']`、`documents` ドキュメント 📄 `['shell:Personal']`、`desktop` デスクトップ 🖼️ `['shell:Desktop']`、`pictures` ピクチャ 🏞️ `['shell:My Pictures']`、`music` ミュージック 🎵 `['shell:My Music']`、`videos` ビデオ 🎬 `['shell:My Video']`、`recycle-bin` ごみ箱 🗑️ `['shell:RecycleBinFolder']`、`startup` スタートアップ 🚀 `['shell:Startup']`
- ツール: `calc` 電卓 🧮 exec `calc.exe []`、`notepad` メモ帳 📝 exec `notepad.exe []`、`paint` ペイント 🖌️ exec `mspaint.exe []`、`snip` 画面の切り取り ✂️ uri `ms-screenclip:`
- 操作: `lock` 画面のロック 🔒 exec `rundll32.exe ['user32.dll,LockWorkStation']`

- [ ] **Step 4: 成功を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: プリセットと設定の検証"`

---

### Task 3: ホットキー文字列とグローバルホットキー登録

**Files:**
- Create: `src/shared/accelerator.ts`, `src/main/hotkeys.ts`
- Test: `tests/unit/accelerator.test.ts`, `tests/unit/hotkeys.test.ts`

**Interfaces:**
- Consumes: `Config`, `HotkeyStatus`
- Produces:
  ```ts
  // accelerator.ts
  export interface KeyLike { code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }
  export function acceleratorFromKeyEvent(e: KeyLike): string | null;
  export function formatAccelerator(acc: string): string;
  // hotkeys.ts（electron を import しない）
  export interface HotkeyRegistrar { register(acc: string, cb: () => void): boolean; unregisterAll(): void }
  export interface HotkeyHandlers { togglePanel(): void; launchTile(id: string): void }
  export function applyHotkeys(reg: HotkeyRegistrar, config: Config, handlers: HotkeyHandlers): HotkeyStatus;
  ```

- [ ] **Step 1: 失敗するテストを書く**（`k(code, mods)` は KeyLike を作るヘルパ、`configWith(tiles)` は `defaultConfig()` の settings と与えた tiles で Config を作るテスト内ヘルパ）

```ts
test('acceleratorFromKeyEvent', () => {
  expect(acceleratorFromKeyEvent(k('KeyK',{ctrl:1,alt:1}))).toBe('Control+Alt+K');
  expect(acceleratorFromKeyEvent(k('Space',{ctrl:1,alt:1}))).toBe('Control+Alt+Space');
  expect(acceleratorFromKeyEvent(k('Digit1',{alt:1}))).toBe('Alt+1');
  expect(acceleratorFromKeyEvent(k('KeyQ',{meta:1,shift:1}))).toBe('Shift+Super+Q');
  expect(acceleratorFromKeyEvent(k('F5',{}))).toBe('F5');           // F キーは単独可
  expect(acceleratorFromKeyEvent(k('KeyA',{}))).toBeNull();          // 修飾なし
  expect(acceleratorFromKeyEvent(k('KeyA',{shift:1}))).toBeNull();   // Shift だけでは不可
  expect(acceleratorFromKeyEvent(k('ShiftLeft',{shift:1}))).toBeNull();
  expect(acceleratorFromKeyEvent(k('Escape',{ctrl:1}))).toBeNull();  // Esc は予約
});
test('formatAccelerator', () => {
  expect(formatAccelerator('Control+Alt+Space')).toBe('Ctrl + Alt + Space');
  expect(formatAccelerator('Shift+Super+Q')).toBe('Shift + Win + Q');
});
test('applyHotkeys registers panel and tile hotkeys, reports failures', () => {
  const taken = new Set(['Control+Alt+X']); // OS / 他アプリが使用中
  const registered = new Map<string, () => void>(); let cleared = 0;
  const reg = { register: (a, cb) => { if (taken.has(a) || registered.has(a)) return false; registered.set(a, cb); return true; },
                unregisterAll: () => { cleared++; registered.clear(); } };
  const launched: string[] = []; let toggled = 0;
  const cfg = configWith([{id:'a',hotkey:'Control+Alt+A'},{id:'b',hotkey:'Control+Alt+A'},{id:'c',hotkey:'Control+Alt+X'},{id:'d',hotkey:'Control+Alt+Space'},{id:'e',hotkey:null}]);
  const st = applyHotkeys(reg, cfg, { togglePanel: () => toggled++, launchTile: id => launched.push(id) });
  expect(cleared).toBe(1);
  expect(st).toEqual({ panel: true, failedTileIds: ['b','c','d'] });
  registered.get('Control+Alt+A')!(); registered.get('Control+Alt+Space')!();
  expect(launched).toEqual(['a']); expect(toggled).toBe(1);
});
test('applyHotkeys reports panel hotkey failure', () => {
  const reg = { register: () => false, unregisterAll: () => {} };
  expect(applyHotkeys(reg, defaultConfig(), { togglePanel(){}, launchTile(){} }).panel).toBe(false);
});
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/unit/accelerator.test.ts tests/unit/hotkeys.test.ts` / Expected: FAIL

- [ ] **Step 3: 実装**

修飾キーの順は `Control, Alt, Shift, Super`。`Control`/`Alt`/`Super` のどれかが必須（F1〜F24 は単独可）。code の対応: `KeyX→X`, `DigitN→N`, `F1..F24`, `Space`, `Enter`, `Tab`, `Backspace`, `Delete`, `Insert`, `Home`, `End`, `PageUp`, `PageDown`, `ArrowUp/Down/Left/Right→Up/Down/Left/Right`, `Minus→-`, `Equal→=`, `Comma→,`, `Period→.`, `Slash→/`, `Semicolon→;`, `Quote→'`, `BracketLeft→[`, `BracketRight→]`, `Backslash→\`, `Backquote→` + "`"、`Numpad0..9→num0..num9`。それ以外と `Escape` は null。表示は `Control→Ctrl`, `Super→Win`, 区切り ` + `。

`applyHotkeys`: 最初に `unregisterAll()`、次にパネル用、続いて tiles 順に登録。登録失敗（false）のグリッド id を順に `failedTileIds` へ。

- [ ] **Step 4: 成功を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: ホットキーの記録と登録"`

---

### Task 4: 設定ファイルの保存と読み込み

**Files:**
- Create: `src/main/store.ts`
- Test: `tests/unit/store.test.ts`

**Interfaces:**
- Consumes: `defaultConfig`, `parseConfig`, `Config`
- Produces:
  ```ts
  export interface LoadResult { config: Config; notice: string | null }
  export const BROKEN_NOTICE = '設定ファイルを読み込めなかったため、初期状態で起動しました（元のファイルは config.broken-*.json に退避しました）';
  export class ConfigStore {
    constructor(dir: string, now?: () => Date);
    readonly file: string;            // <dir>/config.json
    load(): LoadResult;
    save(config: Config): void;
  }
  export function readConfigFile(file: string): ParseResult;     // 読み込み（インポート）用
  export function writeConfigFile(file: string, config: Config): void; // 書き出し用（整形 JSON）
  ```

- [ ] **Step 1: 失敗するテストを書く**（一時ディレクトリは `fs.mkdtempSync(os.tmpdir()+'/store-')`）

```ts
test('missing file → defaults and writes them', () => {
  const s = new ConfigStore(dir);
  expect(s.load()).toEqual({ config: defaultConfig(), notice: null });
  expect(JSON.parse(fs.readFileSync(s.file, 'utf8'))).toEqual(defaultConfig());
});
test('save then load round-trips, no temp file left behind', () => {
  const s = new ConfigStore(dir); const c = defaultConfig(); c.tiles[0].label = '日本語 ラベル';
  s.save(c);
  expect(new ConfigStore(dir).load().config).toEqual(c);
  expect(fs.readdirSync(dir)).toEqual(['config.json']);
});
test('broken JSON is moved aside with timestamp and defaults are used', () => {
  fs.writeFileSync(path.join(dir,'config.json'), '{ not json');
  const s = new ConfigStore(dir, () => new Date(2026, 11, 18, 9, 5, 7));
  expect(s.load()).toEqual({ config: defaultConfig(), notice: BROKEN_NOTICE });
  expect(fs.readFileSync(path.join(dir,'config.broken-20261218-090507.json'),'utf8')).toBe('{ not json');
});
test('unsupported version is also moved aside', () => {
  fs.writeFileSync(path.join(dir,'config.json'), JSON.stringify({ version: 9 }));
  expect(new ConfigStore(dir).load().notice).toBe(BROKEN_NOTICE);
});
test('dropped tiles are reported', () => {
  const c = defaultConfig(); c.tiles.push({ ...c.tiles[0], id: 'dup-overlap' });
  fs.writeFileSync(path.join(dir,'config.json'), JSON.stringify(c));
  expect(new ConfigStore(dir).load().notice).toBe('一部のグリッド（1件）が不正だったため除外しました');
});
test('readConfigFile reports unreadable JSON without throwing', () => {
  fs.writeFileSync(path.join(dir,'x.json'), 'nope');
  expect(readConfigFile(path.join(dir,'x.json'))).toEqual({ ok: false, error: 'JSONとして読み込めません' });
});
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/unit/store.test.ts` / Expected: FAIL

- [ ] **Step 3: 実装** — 保存は `mkdirSync(dir,{recursive:true})` → `config.json.tmp` に書く → `renameSync` で置き換え。退避名は `config.broken-YYYYMMDD-HHmmss.json`（ローカル時刻）。

- [ ] **Step 4: 成功を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: 設定ファイルの保存と復旧"`

---

### Task 5: 起動の振り分け

**Files:**
- Create: `src/main/launcher.ts`
- Test: `tests/unit/launcher.test.ts`

**Interfaces:**
- Consumes: `Target`, `LaunchResult`, `findPreset`, `isLaunchableUrl`
- Produces:
  ```ts
  export interface LaunchDeps {
    openPath(p: string): Promise<string>;             // Electron shell.openPath（失敗時はメッセージ、成功時 ''）
    openExternal(url: string): Promise<void>;
    spawnDetached(file: string, args: string[]): void;  // 失敗時は throw
    focusExisting(exePath: string): boolean;
  }
  export function splitArgs(s: string): string[];
  export async function launch(target: Target, deps: LaunchDeps): Promise<LaunchResult>;
  ```

- [ ] **Step 1: 失敗するテストを書く**（`fakeDeps()` は呼び出しを記録し、`focusExisting` の戻り値を指定できる）

```ts
test('splitArgs handles quotes and Japanese', () => {
  expect(splitArgs('--a "b c" d')).toEqual(['--a','b c','d']);
  expect(splitArgs('"--profile=a b"  ファイル')).toEqual(['--profile=a b','ファイル']);
  expect(splitArgs('   ')).toEqual([]);
});
test('path with spaces and Japanese is opened as-is', async () => {
  const d = fakeDeps();
  expect(await launch({ kind:'path', path:'C:\\Users\\山田\\My Docs\\メモ 1.txt' }, d)).toEqual({ ok:true, focused:false });
  expect(d.calls).toEqual([['openPath','C:\\Users\\山田\\My Docs\\メモ 1.txt']]);
});
test('exe with args is spawned; running exe is focused instead', async () => {
  const d = fakeDeps();
  await launch({ kind:'path', path:'C:\\Tools\\a b.exe', args:'"--x=1 2" y' }, d);
  expect(d.calls).toContainEqual(['spawn','C:\\Tools\\a b.exe',['--x=1 2','y']]);
  const f = fakeDeps({ focus: true });
  expect(await launch({ kind:'path', path:'C:\\Tools\\a.EXE' }, f)).toEqual({ ok:true, focused:true });
  expect(f.calls).toEqual([['focus','C:\\Tools\\a.EXE']]);
});
test('openPath error string becomes a failure', async () => {
  const d = fakeDeps({ openPathError: 'Failed to open path' });
  expect(await launch({ kind:'path', path:'C:\\nope' }, d)).toEqual({ ok:false, error:'Failed to open path' });
});
test('app: focus by exe, else shortcut, else AppsFolder', async () => {
  const a = fakeDeps({ focus: true });
  await launch({ kind:'app', appId:'Chrome', name:'Chrome', lnkPath:'C:\\x\\Chrome.lnk', exePath:'C:\\c\\chrome.exe' }, a);
  expect(a.calls).toEqual([['focus','C:\\c\\chrome.exe']]);
  const b = fakeDeps();
  await launch({ kind:'app', appId:'Chrome', name:'Chrome', lnkPath:'C:\\x\\Chrome.lnk', exePath:'C:\\c\\chrome.exe' }, b);
  expect(b.calls.at(-1)).toEqual(['openPath','C:\\x\\Chrome.lnk']);
  const c = fakeDeps();
  await launch({ kind:'app', appId:'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App', name:'電卓' }, c);
  expect(c.calls).toEqual([['spawn','explorer.exe',['shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App']]]);
});
test('system presets run their command', async () => {
  const d = fakeDeps();
  await launch({ kind:'system', presetId:'settings-display' }, d);
  await launch({ kind:'system', presetId:'downloads' }, d);
  expect(d.calls).toEqual([['openExternal','ms-settings:display'],['spawn','explorer.exe',['shell:Downloads']]]);
  expect(await launch({ kind:'system', presetId:'nope' }, d)).toEqual({ ok:false, error:'不明な機能です: nope' });
});
test('url: only launchable schemes', async () => {
  const d = fakeDeps();
  expect(await launch({ kind:'url', url:'https://example.com' }, d)).toEqual({ ok:true, focused:false });
  expect(await launch({ kind:'url', url:'javascript:alert(1)' }, d)).toEqual({ ok:false, error:'このURLは開けません' });
});
test('thrown errors become failures', async () => {
  const d = fakeDeps({ spawnThrows: new Error('ENOENT') });
  expect(await launch({ kind:'system', presetId:'calc' }, d)).toEqual({ ok:false, error:'ENOENT' });
});
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/unit/launcher.test.ts` / Expected: FAIL

- [ ] **Step 3: 実装** — `.exe` 判定は大文字小文字無視。`focusExisting` は `.exe` のパス（`path` 種類）と `app.exePath` にだけ使う。

- [ ] **Step 4: 成功を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: 起動の振り分け"`

---

### Task 6: Windows 連携（アプリ一覧・前面化）

**Files:**
- Create: `src/main/win/installedApps.ts`, `src/main/win/focusWindow.ts`
- Modify: `package.json`（dependencies に `koffi`）
- Test: `tests/unit/installedApps.test.ts`

**Interfaces:**
- Consumes: `InstalledApp`
- Produces:
  ```ts
  // installedApps.ts
  export interface ShortcutInfo { name: string; lnkPath: string; exePath?: string }
  export function parseStartApps(json: string): Array<{ name: string; appId: string }>;
  export function mergeApps(startApps: Array<{ name: string; appId: string }>, shortcuts: ShortcutInfo[]): InstalledApp[];
  export async function listInstalledApps(readShortcutTarget: (lnk: string) => string | null): Promise<InstalledApp[]>;
  // focusWindow.ts
  export function focusExistingWindow(exePath: string): boolean;
  ```

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('parseStartApps accepts array, single object (PowerShell quirk), empty output and BOM', () => {
  expect(parseStartApps('[{"Name":"電卓","AppID":"Calc!App"},{"Name":"Chrome","AppID":"Chrome"}]'))
    .toEqual([{ name:'電卓', appId:'Calc!App' },{ name:'Chrome', appId:'Chrome' }]);
  expect(parseStartApps('{"Name":"電卓","AppID":"Calc!App"}')).toEqual([{ name:'電卓', appId:'Calc!App' }]);
  expect(parseStartApps('')).toEqual([]);
  expect(parseStartApps('\uFEFF[]')).toEqual([]);
  expect(parseStartApps('garbage')).toEqual([]);
});
test('mergeApps attaches shortcut info by name, adds shortcut-only apps, skips uninstallers, sorts', () => {
  const r = mergeApps(
    [{ name:'Chrome', appId:'Chrome' }, { name:'電卓', appId:'Calc!App' }],
    [{ name:'chrome', lnkPath:'C:\\SM\\Chrome.lnk', exePath:'C:\\c\\chrome.exe' },
     { name:'Tool', lnkPath:'C:\\SM\\Tool.lnk' },
     { name:'Uninstall Tool', lnkPath:'C:\\SM\\Uninstall Tool.lnk' },
     { name:'Tool をアンインストール', lnkPath:'C:\\SM\\u.lnk' }]);
  expect(r).toEqual([
    { name:'Chrome', appId:'Chrome', lnkPath:'C:\\SM\\Chrome.lnk', exePath:'C:\\c\\chrome.exe' },
    { name:'Tool', appId:'C:\\SM\\Tool.lnk', lnkPath:'C:\\SM\\Tool.lnk' },
    { name:'電卓', appId:'Calc!App' },
  ]);
});
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/unit/installedApps.test.ts` / Expected: FAIL

- [ ] **Step 3: 実装**

- `mergeApps`: 名前の比較は trim + 小文字。`/uninstall|アンインストール/i` を含むショートカットは除外。並びは `a.name.localeCompare(b.name, 'ja')`。
- `listInstalledApps`（Windows 以外は `[]`）: `execFile('powershell.exe', ['-NoProfile','-NonInteractive','-Command','[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress'], { windowsHide: true, timeout: 15000, maxBuffer: 16*1024*1024 })`。ショートカットは `%ProgramData%\Microsoft\Windows\Start Menu\Programs` と `%APPDATA%\Microsoft\Windows\Start Menu\Programs` を再帰で `.lnk` 収集、`exePath` は `readShortcutTarget` の結果が `.exe` で終わる場合のみ。どちらかが失敗しても取れた方だけで返す。
- `focusExistingWindow`（Windows 以外・例外時は false）: koffi で `user32.dll` / `kernel32.dll` を読み込み（koffi 3 の API は `node_modules/koffi` の README で確認）。`EnumWindows` で、`IsWindowVisible` かつ `GetWindow(hwnd, GW_OWNER=4)` が 0 のトップレベルウィンドウのうち、`GetWindowThreadProcessId` → `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION=0x1000)` → `QueryFullProcessImageNameW` のパスが `exePath` と大文字小文字無視で一致する最初のものを選ぶ。`IsIconic` なら `ShowWindow(hwnd, SW_RESTORE=9)`。前面化の制限を避けるため `keybd_event(VK_MENU=0x12, 0, 0, 0)` と `keybd_event(0x12, 0, KEYEVENTF_KEYUP=2, 0)` の後に `SetForegroundWindow`。見つかれば true。ライブラリ読み込みは初回呼び出し時に 1 回だけ。

- [ ] **Step 4: 成功を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS（`focusWindow.ts` は型チェックのみ。Windows での確認は Task 13 の手順書に記載）

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: アプリ一覧と起動済みウィンドウの前面化"`

---

### Task 7: 画面の土台と通常モード

**Files:**
- Create: `scripts/build.mjs`, `src/shared/api.ts`, `src/shared/ipc.ts`
- Create: `src/renderer/index.html`, `styles.css`, `main.tsx`, `api.ts`, `App.tsx`, `Panel.tsx`, `TileView.tsx`, `Toolbar.tsx`, `Toast.tsx`
- Create: `playwright.config.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/normal.spec.ts`
- Modify: `package.json`（deps `preact`、devDeps `esbuild`, `@playwright/test@1.63.0`、scripts `build`, `e2e`）

**Interfaces:**
- Consumes: Task 1〜3 の型、`findPreset`, `formatAccelerator`
- Produces:
  ```ts
  // shared/api.ts
  export type ImportResult = { ok: true; config: Config; dropped: number } | { ok: false; error: string };
  export type PanelEvent = { type: 'shown' } | { type: 'enter-edit' } | { type: 'open-settings' };
  export interface AppState { config: Config; notice: string | null; hotkeyStatus: HotkeyStatus }
  export interface PanelApi {
    getState(): Promise<AppState>;
    saveConfig(config: Config): Promise<HotkeyStatus>;
    launch(tileId: string): Promise<LaunchResult>;
    hidePanel(): void;
    setEditing(editing: boolean): void;
    listInstalledApps(): Promise<InstalledApp[]>;
    getIcon(target: Target): Promise<string | null>;
    pickPath(kind: 'file' | 'folder'): Promise<string | null>;
    getPathForFile(file: File): string;
    exportConfig(): Promise<boolean>;
    importConfig(): Promise<ImportResult | null>;
    suspendHotkeys(suspend: boolean): void;
    onEvent(cb: (e: PanelEvent) => void): () => void;
  }
  // shared/ipc.ts
  export const IPC = { getState: 'panel:get-state', saveConfig: 'panel:save-config', launch: 'panel:launch', hide: 'panel:hide',
    setEditing: 'panel:set-editing', listApps: 'panel:list-apps', getIcon: 'panel:get-icon', pickPath: 'panel:pick-path',
    exportConfig: 'panel:export', importConfig: 'panel:import', suspendHotkeys: 'panel:suspend-hotkeys', event: 'panel:event' } as const;
  // tests/e2e/fixtures.ts
  export interface MockOptions { config: Config; notice?: string | null; hotkeyStatus?: HotkeyStatus; launchResult?: LaunchResult;
    saveStatus?: HotkeyStatus; apps?: InstalledApp[]; pickPath?: string | null; importResult?: ImportResult | null }
  export async function openPanel(page: Page, opts: MockOptions): Promise<void>;
  export async function calls(page: Page, name: keyof PanelApi): Promise<unknown[][]>;
  export async function emit(page: Page, e: PanelEvent): Promise<void>;
  export function configWith(tiles: Partial<Tile>[], settings?: Partial<Settings>): Config;
  ```
- data-testid: `panel`, `tile`（各グリッド、`data-tile-id` 属性付き）, `tile-label`, `edit-toggle`, `toolbar`, `toolbar-done`, `toast`

- [ ] **Step 1: ビルドと画面の受け皿を作る**

`scripts/build.mjs`（esbuild, sourcemap 付き）: `src/main/main.ts → dist/main.js`（platform node, format cjs, external `electron`, `koffi`）、`src/preload/preload.ts → dist/preload.js`（cjs, external `electron`）、`src/renderer/main.tsx → dist/renderer/app.js`（browser, iife, `jsx: 'automatic'`, `jsxImportSource: 'preact'`）、`index.html` と `styles.css` を `dist/renderer/` にコピー。`src/main` と `src/preload` がまだ無い場合はそのエントリを飛ばす。scripts: `"build": "node scripts/build.mjs"`, `"e2e": "npm run build && playwright test"`。`index.html` に CSP `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'`、`<html lang="ja">`、title `マイパネル`。`playwright.config.ts`: `testDir: 'tests/e2e'`, viewport 600×600。`fixtures.ts` のモックは `page.addInitScript` で `window.panelApi` を定義し、各呼び出しを `window.__calls` に `[name, ...args]` で記録。`saveConfig` は `saveStatus ?? {panel:true, failedTileIds:[]}`、`getIcon` は null、`getPathForFile(f)` は `'C:\\dropped\\' + f.name` を返す。`openPanel` は `dist/renderer/index.html` を file URL で開く。

- [ ] **Step 2: 失敗するテストを書く**（`tests/e2e/normal.spec.ts`）

```ts
test('tiles are placed proportionally at 600px and 360px', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a', x:6, y:12, w:18, h:9, label:'設定' }]) });
  await expect(page.getByTestId('tile')).toHaveCount(1);
  expect(await page.getByTestId('tile').boundingBox()).toEqual({ x:60, y:120, width:180, height:90 });
  await page.setViewportSize({ width:360, height:360 });
  expect(await page.getByTestId('tile').boundingBox()).toEqual({ x:36, y:72, width:108, height:54 });
});
test('double trigger: single click does nothing, double click launches and hides', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a', trigger:'double' }]) });
  await page.getByTestId('tile').click();
  expect(await calls(page,'launch')).toEqual([]);
  await page.getByTestId('tile').dblclick();
  await expect.poll(() => calls(page,'launch')).toEqual([['a']]);
  await expect.poll(() => calls(page,'hidePanel')).toHaveLength(1);
});
test('single trigger launches on click; hideAfterLaunch=false keeps panel', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a', trigger:'single' }], { hideAfterLaunch:false }) });
  await page.getByTestId('tile').click();
  await expect.poll(() => calls(page,'launch')).toEqual([['a']]);
  expect(await calls(page,'hidePanel')).toEqual([]);
});
test('launch failure shows a toast and keeps the panel', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a' }]), launchResult: { ok:false, error:'ENOENT' } });
  await page.getByTestId('tile').dblclick();
  await expect(page.getByTestId('toast')).toHaveText('起動できませんでした: ENOENT');
  expect(await calls(page,'hidePanel')).toEqual([]);
});
test('unassigned tile does not launch', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a', target:null }]) });
  await page.getByTestId('tile').dblclick();
  expect(await calls(page,'launch')).toEqual([]);
});
test('Esc hides the panel', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await page.keyboard.press('Escape');
  await expect.poll(() => calls(page,'hidePanel')).toHaveLength(1);
});
test('startup notice and failed hotkeys are shown', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a', hotkey:'Control+Alt+K' }]), notice:'お知らせ', hotkeyStatus:{ panel:false, failedTileIds:['a'] } });
  await expect(page.getByTestId('toast')).toContainText('お知らせ');
  await expect(page.getByTestId('toast')).toContainText('ホットキー「Ctrl + Alt + Space」を登録できませんでした（他のアプリが使用中の可能性があります）');
  await expect(page.getByTestId('toast')).toContainText('ホットキー「Ctrl + Alt + K」を登録できませんでした（他のアプリが使用中の可能性があります）');
});
test('edit toggle and tray event enter edit mode', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await page.getByTestId('edit-toggle').click();
  await expect(page.getByTestId('toolbar')).toBeVisible();
  await expect.poll(() => calls(page,'setEditing')).toEqual([[true]]);
  await page.getByTestId('toolbar-done').click();
  await expect(page.getByTestId('toolbar')).toBeHidden();
  await emit(page, { type:'enter-edit' });
  await expect(page.getByTestId('toolbar')).toBeVisible();
});
```

（`configWith` の既定: label `'テスト'`, color `slate`, trigger `double`, hotkey `null`, target `{kind:'system',presetId:'calc'}`, rect `0,0,10,10`）

- [ ] **Step 3: 失敗を確認** — Run: `npm run e2e -- tests/e2e/normal.spec.ts` / Expected: FAIL

- [ ] **Step 4: 実装**

- `App.tsx`: 起動時 `getState()`、`mode: 'normal' | 'edit'`。`notice` と失敗したホットキーを `Toast` に並べて表示（4 秒で消える、複数行可）。起動成功かつ `hideAfterLaunch` なら `hidePanel()`。`Esc` は通常モードで `hidePanel()`（編集モードでは選択解除、ダイアログ表示中はダイアログを閉じる）。`onEvent`: `enter-edit` で編集モード、`open-settings` は Task 12 で使う。モード変更時に `setEditing`。
- `Panel.tsx`: `data-testid="panel"` が全面。グリッドは `left/top/width/height` をパーセントで配置。
- `TileView.tsx`: `data-testid="tile"` の要素はグリッドの矩形ぴったり（テストが座標を見る）。色クラス `tile--<color>` は内側の要素に付け、3px の余白で隣と離して見せる。アイコンは system ならプリセットの glyph、それ以外は `getIcon(target)`（target の JSON をキーに画面側でキャッシュ）、無ければ label の 1 文字目。下に `tile-label`。target が null なら薄い表示で「未設定」。
- `edit-toggle`: 右上の小さな ✎（普段は半透明）。`Toolbar` は上中央の小さな帯（この Task では「完了」のみ）。
- 見た目: 背景は角丸 16px の半透明ダーク（`rgba(20,22,28,0.92)`）、文字は白系、フォント `"Segoe UI", "Yu Gothic UI", sans-serif`。

- [ ] **Step 5: 成功を確認** — Run: `npm run e2e && npx vitest run && npx tsc --noEmit` / Expected: すべて PASS

- [ ] **Step 6: Commit** — `git add -A && git commit -m "feat: パネル画面と通常モード"`

---

### Task 8: Electron 本体（ウィンドウ・トレイ・IPC・preload）

**Files:**
- Create: `src/main/main.ts`, `panelWindow.ts`, `tray.ts`, `ipc.ts`, `icons.ts`, `src/preload/preload.ts`
- Create: `scripts/make-icon.mjs`（`build/icon.png` 256×256 を zlib で直接エンコード: 透明背景に角丸の濃紺正方形と 2×2 の明るい四角）
- Modify: `.gitignore`（`build/` を追加。アイコンはビルドのたびに生成）
- Create: `playwright.electron.config.ts`, `tests/electron/smoke.spec.ts`
- Modify: `package.json`（devDeps `electron@45`、scripts `"start": "npm run build && electron ."`, `"test:electron": "npm run build && xvfb-run -a playwright test -c playwright.electron.config.ts"`, `"prebuild": "node scripts/make-icon.mjs"`）

**Interfaces:**
- Consumes: `ConfigStore`, `readConfigFile`, `writeConfigFile`, `parseConfig`, `launch`/`LaunchDeps`, `applyHotkeys`, `listInstalledApps`, `focusExistingWindow`, `IPC`, `PanelApi`
- Produces:
  ```ts
  // panelWindow.ts
  export class PanelController {
    constructor(win: BrowserWindow, getSettings: () => Settings);
    show(): void; hide(): void; toggle(): void;
    setSize(px: number): void;
    setEditing(editing: boolean): void;
    withDialog<T>(fn: () => Promise<T>): Promise<T>;   // 実行中は blur で隠さない
    send(e: PanelEvent): void;
  }
  // icons.ts
  export async function iconFor(target: Target): Promise<string | null>;  // data URL
  ```

- [ ] **Step 1: 失敗するテストを書く**（`tests/electron/smoke.spec.ts`、`_electron` を使い、`env` に `LAUNCHER_USER_DATA=<一時ディレクトリ>`）

```ts
test('starts with sample tiles in a square window and writes config', async () => {
  const app = await electron.launch({ args: ['dist/main.js','--no-sandbox'], env: { ...process.env, LAUNCHER_USER_DATA: dir } });
  const win = await app.firstWindow();
  await expect(win.getByTestId('tile')).toHaveCount(5);
  const b = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
  expect(b.width).toBe(600); expect(b.height).toBe(600);
  expect(fs.existsSync(path.join(dir,'config.json'))).toBe(true);
  await app.close();
});
test('--hidden starts without showing the panel', async () => {
  const app = await electron.launch({ args: ['dist/main.js','--no-sandbox','--hidden'], env: { ...process.env, LAUNCHER_USER_DATA: dir } });
  await app.firstWindow();
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(false);
  await app.close();
});
test('saving a new panel size resizes the window and persists', async () => {
  const app = await electron.launch({ args: ['dist/main.js','--no-sandbox'], env: { ...process.env, LAUNCHER_USER_DATA: dir } });
  const win = await app.firstWindow();
  await win.evaluate(async () => { const s = await window.panelApi.getState(); s.config.settings.panelSize = 400; await window.panelApi.saveConfig(s.config); });
  const b = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
  expect([b.width, b.height]).toEqual([400, 400]);
  expect(JSON.parse(fs.readFileSync(path.join(dir,'config.json'),'utf8')).settings.panelSize).toBe(400);
  await app.close();
});
```

- [ ] **Step 2: 失敗を確認** — Run: `npm run test:electron` / Expected: FAIL

- [ ] **Step 3: 実装**

- `main.ts`: `LAUNCHER_USER_DATA` があれば ready 前に `app.setPath('userData', …)`。`requestSingleInstanceLock()`、失敗なら quit、`second-instance` で `show()`。Windows では `app.setAppUserModelId('com.mypanel.launcher')`。`ConfigStore(app.getPath('userData')).load()`。`--hidden` が無ければ起動時に表示。`window-all-closed` でも終了しない（トレイ常駐）。
- `panelWindow.ts`: `BrowserWindow({ width: size, height: size, frame:false, transparent:true, resizable:false, show:false, skipTaskbar:true, alwaysOnTop:true, fullscreenable:false, maximizable:false, minimizable:false, title:'マイパネル', backgroundColor:'#00000000', webPreferences:{ preload, contextIsolation:true, sandbox:true, nodeIntegration:false } })`。`show()` はカーソルのあるディスプレイ（`screen.getDisplayNearestPoint(screen.getCursorScreenPoint())`）の `workArea` 中央に置いて `show()`+`focus()`、`send({type:'shown'})`。`blur` で `hideOnBlur && !editing && dialogDepth === 0` なら隠す。`setSize` は `setSize(px, px)` 後に中央へ置き直す。
- `tray.ts`: アイコン `build/icon.png`（16px に縮小）、ツールチップ `マイパネル`。ダブルクリックで `toggle()`。メニュー: `パネルを表示` / `編集モード`（表示して `enter-edit`）/ `設定`（表示して `open-settings`）/ 区切り / `終了`。設定の変更は画面側だけが行う（本体から設定を書き換えると画面の状態とずれるため）。
- `ipc.ts`: `saveConfig` は受け取った値を必ず `parseConfig` で検証し、失敗なら reject。成功時は保存、`setSize`、`app.setLoginItemSettings({ openAtLogin, args:['--hidden'] })`（Windows のみ）、ホットキー再登録の結果を返す。`launch(tileId)` は保存済み設定から target を引いて `launch()`（deps: `shell.openPath`, `shell.openExternal`, `spawn(file,args,{detached:true,stdio:'ignore'}).unref()`, `focusExistingWindow`）。`pickPath`/`exportConfig`/`importConfig` は `withDialog` で囲んだネイティブダイアログ（JSON フィルタ、既定ファイル名 `mypanel-config.json`）。`suspendHotkeys(true)` で `globalShortcut.unregisterAll()`、false で再登録。`listApps` は `listInstalledApps(lnk => { try { return shell.readShortcutLink(lnk).target } catch { return null } })` を初回だけ実行してキャッシュ。
- `icons.ts`: path / app（`exePath` → `lnkPath` の順）に `app.getFileIcon(p, { size: 'large' })` → `toDataURL()`、Map でキャッシュ、失敗は null。system と url は null。
- `preload.ts`: `contextBridge.exposeInMainWorld('panelApi', api)`。`getPathForFile` は `webUtils.getPathForFile`。`onEvent` は `ipcRenderer.on(IPC.event, …)` の購読解除関数を返す。

- [ ] **Step 4: 成功を確認** — Run: `npm run test:electron && npm run e2e && npx vitest run && npx tsc --noEmit` / Expected: すべて PASS

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: Electron 本体とトレイ常駐"`

---

### Task 9: 編集モードの作成・移動・サイズ変更・吸着

**Files:**
- Modify: `src/renderer/Panel.tsx`, `App.tsx`, `styles.css`
- Test: `tests/e2e/edit-gestures.spec.ts`

**Interfaces:**
- Consumes: `rectFromPoints`, `moveRect`, `applyResize`, `snapMove`, `snapResize`, `canPlace`, `MIN_TILE`, `SNAP_UNITS`
- Produces: `tests/e2e/fixtures.ts` に `enterEdit(page)`, `drag(page, from: [number, number], to: [number, number])`, `lastSaved(page): Promise<Config>`, `lastSavedOrNull(page): Promise<Config | null>` を追加
- Produces: data-testid `ghost`（操作中の矩形、重なり時は `data-invalid="true"`）、`guide`、`handle-<n|s|e|w|ne|nw|se|sw>`（選択中のグリッドだけ）、選択中のグリッドは `data-selected="true"`、`tile-dialog`（Task 11 で中身を作る。この Task では開いたことが分かる空の枠でよい）
- App の状態に `selectedId: string | null` と `dialogTileId: string | null` を追加

- [ ] **Step 1: 失敗するテストを書く**（すべて 600px、1 目盛り = 10px。`enterEdit(page)` は `edit-toggle` をクリック。`drag(page, from, to)` は `mouse.move/down/move(steps:5)/up`）

```ts
test('drag on empty space creates a tile and opens the dialog', async ({ page }) => {
  await openPanel(page, { config: configWith([]) }); await enterEdit(page);
  await drag(page, [100,100], [220,200]);
  await expect(page.getByTestId('tile')).toHaveCount(1);
  expect(await page.getByTestId('tile').boundingBox()).toEqual({ x:100, y:100, width:120, height:100 });
  await expect(page.getByTestId('tile-dialog')).toBeVisible();
  const saved = (await calls(page,'saveConfig')).at(-1)![0] as Config;
  expect(saved.tiles[0]).toMatchObject({ x:10, y:10, w:12, h:10, label:'新しいグリッド', color:'slate', trigger:'double', hotkey:null, target:null });
});
test('click or tiny drag on empty space creates nothing', async ({ page }) => {
  await openPanel(page, { config: configWith([]) }); await enterEdit(page);
  await page.mouse.click(300,300);
  await drag(page, [300,300], [315,315]);
  await expect(page.getByTestId('tile')).toHaveCount(0);
  expect(await calls(page,'saveConfig')).toEqual([]);
});
test('creating over an existing tile is refused', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a', x:10, y:10, w:10, h:10 }]) }); await enterEdit(page);
  await drag(page, [50,50], [150,150]);   // starts on empty space, ends over 'a'
  await expect(page.getByTestId('tile')).toHaveCount(1);
});
test('move snaps to the neighbour edge with a guide', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a', x:0, y:0, w:10, h:10 }, { id:'b', x:30, y:0, w:10, h:10 }]) }); await enterEdit(page);
  await page.mouse.move(350,50); await page.mouse.down(); await page.mouse.move(160,50,{ steps:5 });
  await expect(page.getByTestId('guide')).toHaveCount(1);
  await page.mouse.up();
  expect((await page.locator('[data-tile-id="b"]').boundingBox())!.x).toBe(100);   // x=11 → snapped to 10
  await expect(page.getByTestId('guide')).toHaveCount(0);
});
test('drop on another tile reverts', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a', x:0, y:0, w:10, h:10 }, { id:'b', x:30, y:0, w:10, h:10 }]) }); await enterEdit(page);
  await page.mouse.move(350,50); await page.mouse.down(); await page.mouse.move(60,50,{ steps:5 });
  await expect(page.getByTestId('ghost')).toHaveAttribute('data-invalid','true');
  await page.mouse.up();
  expect((await page.locator('[data-tile-id="b"]').boundingBox())!.x).toBe(300);
});
test('releasing outside the window ends the gesture', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'b', x:30, y:0, w:10, h:10 }]) }); await enterEdit(page);
  await page.mouse.move(350,50); await page.mouse.down(); await page.mouse.move(700,50,{ steps:5 }); await page.mouse.up();
  await expect(page.getByTestId('ghost')).toHaveCount(0);
  const box = (await page.locator('[data-tile-id="b"]').boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(600);
});
test('resize with the east handle', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a', x:0, y:0, w:10, h:10 }]) }); await enterEdit(page);
  await page.locator('[data-tile-id="a"]').click();
  const h = (await page.getByTestId('handle-e').boundingBox())!;
  await drag(page, [h.x + h.width/2, h.y + h.height/2], [h.x + h.width/2 + 50, h.y + h.height/2]);
  expect((await page.locator('[data-tile-id="a"]').boundingBox())!.width).toBe(150);
});
test('double click in edit mode opens the dialog and does not launch', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a' }]) }); await enterEdit(page);
  await page.locator('[data-tile-id="a"]').dblclick();
  await expect(page.getByTestId('tile-dialog')).toBeVisible();
  expect(await calls(page,'launch')).toEqual([]);
});
```

- [ ] **Step 2: 失敗を確認** — Run: `npm run e2e -- tests/e2e/edit-gestures.spec.ts` / Expected: FAIL

- [ ] **Step 3: 実装** — `Panel.tsx` にポインタ操作を実装。目盛り換算は `units = px / (panelWidth / GRID)`。

- 空き場所で pointerdown → 作成。ゴーストは `rectFromPoints(開始点, 現在点)`、`canPlace` でなければ `data-invalid`。離した時に `w,h >= MIN_TILE` かつ置けるなら追加（id は `crypto.randomUUID()`）、保存、そのグリッドの登録ダイアログを開く。
- グリッド上で pointerdown → 選択 + 移動。差分は `Math.round(Δpx / unitPx)`、`snapMove(moveRect(start, dx, dy), others, SNAP_UNITS)`。離した時に置けるなら確定・保存、置けなければ元へ。
- ハンドルで pointerdown → `snapResize(applyResize(start, edges, dx, dy), edges, others, SNAP_UNITS)`。
- 3px 未満の動きはクリック扱い（作成・移動しない）。`setPointerCapture` を使い、`pointerup` と `pointercancel` の両方で操作を終える。操作中はツールバーを `pointer-events: none; opacity: .2`。
- ガイドは `guide` 要素として、縦線（`left = pos/GRID*100%`、高さ全体）か横線で描く。

- [ ] **Step 4: 成功を確認** — Run: `npm run e2e && npx tsc --noEmit` / Expected: PASS

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: 編集モードの作成・移動・サイズ変更"`

---

### Task 10: サイズを合わせる・削除・ファイルのドロップ

**Files:**
- Modify: `src/renderer/Toolbar.tsx`, `Panel.tsx`, `App.tsx`
- Test: `tests/e2e/edit-tools.spec.ts`

**Interfaces:**
- Consumes: `matchSize`, `findFreeSpot`, `api.getPathForFile`
- Produces: `tests/e2e/fixtures.ts` に `dropFile(page, at: [number, number], fileName: string)`（`DataTransfer` に `File` を入れて `drop` を dispatch）を追加
- Produces: data-testid `toolbar-match`, `toolbar-delete`, `toolbar-settings`, `match-hint`（「基準にするグリッドをクリック」）, `match-mode-both`, `match-mode-width`, `match-mode-height`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('match size: both', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a', x:0, y:0, w:10, h:10 }, { id:'c', x:0, y:20, w:20, h:15 }]) }); await enterEdit(page);
  await page.locator('[data-tile-id="a"]').click();
  await page.getByTestId('toolbar-match').click();
  await expect(page.getByTestId('match-hint')).toBeVisible();
  await page.locator('[data-tile-id="c"]').click();
  await page.getByTestId('match-mode-both').click();
  expect(await page.locator('[data-tile-id="a"]').boundingBox()).toEqual({ x:0, y:0, width:200, height:150 });
});
test('match size: width only / height only', async ({ page }) => {
  // 同じ配置で width → {w:20,h:10}、別テストで height → {w:10,h:15}
});
test('match size refused when it would overlap', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a', x:0, y:0, w:10, h:10 }, { id:'b', x:12, y:0, w:5, h:5 }, { id:'c', x:0, y:20, w:20, h:15 }]) }); await enterEdit(page);
  await page.locator('[data-tile-id="a"]').click(); await page.getByTestId('toolbar-match').click();
  await page.locator('[data-tile-id="c"]').click(); await page.getByTestId('match-mode-both').click();
  await expect(page.getByTestId('toast')).toHaveText('ほかのグリッドと重なるため、サイズを合わせられません');
  expect((await page.locator('[data-tile-id="a"]').boundingBox())!.width).toBe(100);
});
test('match size refused when it would leave the panel', async ({ page }) => {
  // a を x:50 に置き c(w:20) に合わせる → 'パネルからはみ出すため、サイズを合わせられません'
});
test('Esc cancels match mode', async ({ page }) => { /* toolbar-match 後に Escape → match-hint が消え、サイズ不変 */ });
test('delete removes the selected tile and saves', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a' }]) }); await enterEdit(page);
  await page.locator('[data-tile-id="a"]').click(); await page.getByTestId('toolbar-delete').click();
  await expect(page.getByTestId('tile')).toHaveCount(0);
  expect(((await calls(page,'saveConfig')).at(-1)![0] as Config).tiles).toEqual([]);
});
test('dropping a file on empty space creates a 6x6 path tile there', async ({ page }) => {
  await openPanel(page, { config: configWith([]) });
  await dropFile(page, [300,300], 'メモ 1.txt');   // DataTransfer + File を dispatchEvent('drop') で送るヘルパ
  const saved = ((await calls(page,'saveConfig')).at(-1)![0] as Config).tiles[0];
  expect(saved).toMatchObject({ x:30, y:30, w:6, h:6, label:'メモ 1', target:{ kind:'path', path:'C:\\dropped\\メモ 1.txt' } });
});
test('dropping where it does not fit uses the first free spot', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a', x:28, y:28, w:10, h:10 }]) });
  await dropFile(page, [300,300], 'a.txt');
  expect(((await calls(page,'saveConfig')).at(-1)![0] as Config).tiles[1]).toMatchObject({ x:0, y:0, w:6, h:6 });
});
```

（width / height / はみ出し / Esc の 4 本は、上の both・重なりのテストと同じ形で、期待値をコメントのとおりにして書く）

- [ ] **Step 2: 失敗を確認** — Run: `npm run e2e -- tests/e2e/edit-tools.spec.ts` / Expected: FAIL

- [ ] **Step 3: 実装** — 合わせモードは「選択中 → 基準クリック → 3 択の小さなメニュー（`幅と高さ` / `幅だけ` / `高さだけ`）」。ドロップは通常・編集どちらのモードでも受け付ける。表示名はファイル名から拡張子を除いたもの（フォルダは名前そのまま）。ドロップ地点を左上とした `findFreeSpot(6, 6, tiles, 点)`、見つからなければ toast `空きがないためグリッドを追加できません`。

- [ ] **Step 4: 成功を確認** — Run: `npm run e2e && npx tsc --noEmit` / Expected: PASS

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: サイズ合わせ・削除・ファイルのドロップ"`

---

### Task 11: 登録ダイアログ

**Files:**
- Create: `src/renderer/TileDialog.tsx`, `src/renderer/HotkeyInput.tsx`
- Modify: `src/renderer/App.tsx`, `styles.css`
- Test: `tests/e2e/tile-dialog.spec.ts`

**Interfaces:**
- Consumes: `PRESETS`, `isLaunchableUrl`, `acceleratorFromKeyEvent`, `formatAccelerator`, `api.listInstalledApps`, `api.pickPath`, `api.suspendHotkeys`
- Produces: `HotkeyInput` props `{ value: string | null; onChange(v: string | null): void; taken: string[]; testId?: string }`（`taken` は重複とみなすアクセラレータ一覧。input の testid は `testId ?? 'hotkey-input'`、エラー表示は常に `hotkey-error`。Task 12 でも使う）。`tests/e2e/fixtures.ts` に `openDialog(page, tile: Partial<Tile>, opts?: Partial<MockOptions> & { extraTiles?: Partial<Tile>[] })` を追加。data-testid: `tile-dialog`, `tab-app`, `tab-system`, `tab-path`, `tab-url`, `app-search`, `app-item`（各行、`data-app-id`）, `preset-<id>`, `path-input`, `args-input`, `browse-file`, `browse-folder`, `url-input`, `url-error`, `label-input`, `color-<color>`, `trigger-double`, `trigger-single`, `hotkey-input`, `hotkey-clear`, `hotkey-error`, `dialog-save`, `dialog-cancel`

- [ ] **Step 1: 失敗するテストを書く**（`openDialog(page, tile)` は編集モードでそのグリッドをダブルクリック。`lastSaved(page)` は最後の `saveConfig` の Config）

```ts
test('system preset fills label and saves target', async ({ page }) => {
  await openDialog(page, { id:'a', label:'新しいグリッド', target:null });
  await page.getByTestId('tab-system').click();
  await page.getByTestId('preset-settings-display').click();
  await expect(page.getByTestId('label-input')).toHaveValue('ディスプレイ');
  await page.getByTestId('dialog-save').click();
  await expect(page.getByTestId('tile-dialog')).toBeHidden();
  expect((await lastSaved(page)).tiles[0]).toMatchObject({ label:'ディスプレイ', target:{ kind:'system', presetId:'settings-display' } });
});
test('a label the user typed is not overwritten', async ({ page }) => {
  await openDialog(page, { id:'a', label:'私の設定', target:null });
  await page.getByTestId('tab-system').click(); await page.getByTestId('preset-settings-display').click();
  await expect(page.getByTestId('label-input')).toHaveValue('私の設定');
});
test('installed apps are searchable', async ({ page }) => {
  await openDialog(page, { id:'a', label:'', target:null }, { apps: [
    { name:'メモ帳', appId:'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App' },
    { name:'Google Chrome', appId:'Chrome', lnkPath:'C:\\SM\\Google Chrome.lnk', exePath:'C:\\c\\chrome.exe' } ] });
  await page.getByTestId('tab-app').click();
  await page.getByTestId('app-search').fill('chr');
  await expect(page.getByTestId('app-item')).toHaveCount(1);
  await page.getByTestId('app-item').click(); await page.getByTestId('dialog-save').click();
  expect((await lastSaved(page)).tiles[0]).toMatchObject({ label:'Google Chrome',
    target:{ kind:'app', appId:'Chrome', name:'Google Chrome', lnkPath:'C:\\SM\\Google Chrome.lnk', exePath:'C:\\c\\chrome.exe' } });
});
test('browse fills a Japanese path with spaces; args are kept', async ({ page }) => {
  await openDialog(page, { id:'a', label:'', target:null }, { pickPath:'C:\\Users\\山田\\My Docs\\メモ 1.txt' });
  await page.getByTestId('tab-path').click(); await page.getByTestId('browse-file').click();
  await expect(page.getByTestId('path-input')).toHaveValue('C:\\Users\\山田\\My Docs\\メモ 1.txt');
  await expect(page.getByTestId('label-input')).toHaveValue('メモ 1');
  await page.getByTestId('args-input').fill('"--x=a b"');
  await page.getByTestId('dialog-save').click();
  expect((await lastSaved(page)).tiles[0].target).toEqual({ kind:'path', path:'C:\\Users\\山田\\My Docs\\メモ 1.txt', args:'"--x=a b"' });
  expect(await calls(page,'pickPath')).toEqual([['file']]);
});
test('invalid url blocks saving', async ({ page }) => {
  await openDialog(page, { id:'a', target:null });
  await page.getByTestId('tab-url').click(); await page.getByTestId('url-input').fill('javascript:alert(1)');
  await expect(page.getByTestId('url-error')).toHaveText('このURLは登録できません');
  await expect(page.getByTestId('dialog-save')).toBeDisabled();
});
test('hotkey capture, conflict detection and suspension', async ({ page }) => {
  await openDialog(page, { id:'a' }, { extraTiles: [{ id:'b', x:20, hotkey:'Control+Alt+B' }] });
  await page.getByTestId('hotkey-input').focus();
  await expect.poll(() => calls(page,'suspendHotkeys')).toEqual([[true]]);
  await page.keyboard.press('Control+Alt+K');
  await expect(page.getByTestId('hotkey-input')).toHaveValue('Ctrl + Alt + K');
  await page.keyboard.press('Control+Alt+B');
  await expect(page.getByTestId('hotkey-error')).toHaveText('ほかで使用中のホットキーです');
  await expect(page.getByTestId('dialog-save')).toBeDisabled();
  await page.keyboard.press('Control+Alt+Space');            // パネル用と重複
  await expect(page.getByTestId('hotkey-error')).toHaveText('ほかで使用中のホットキーです');
  await page.keyboard.press('Control+Alt+J');
  await page.getByTestId('label-input').focus();
  await expect.poll(() => calls(page,'suspendHotkeys')).toEqual([[true],[false]]);
  await page.getByTestId('color-teal').click(); await page.getByTestId('trigger-single').click();
  await page.getByTestId('dialog-save').click();
  expect((await lastSaved(page)).tiles.find(t => t.id === 'a')).toMatchObject({ hotkey:'Control+Alt+J', color:'teal', trigger:'single' });
});
test('save reports a hotkey that could not be registered', async ({ page }) => {
  await openDialog(page, { id:'a' }, { saveStatus: { panel:true, failedTileIds:['a'] } });
  await page.getByTestId('hotkey-input').focus(); await page.keyboard.press('Control+Alt+K');
  await page.getByTestId('dialog-save').click();
  await expect(page.getByTestId('toast')).toHaveText('ホットキー「Ctrl + Alt + K」を登録できませんでした（他のアプリが使用中の可能性があります）');
});
test('cancel and Esc discard changes', async ({ page }) => { /* 色を変えて dialog-cancel → 保存されない。開き直して Escape → 閉じる、保存されない */ });
```

- [ ] **Step 2: 失敗を確認** — Run: `npm run e2e -- tests/e2e/tile-dialog.spec.ts` / Expected: FAIL

- [ ] **Step 3: 実装** — ダイアログはパネル内のモーダル（パネル幅の 90%、内部スクロール）。初期タブは target の種類（null なら `system`）。表示名の自動入力は「現在の表示名が空か `新しいグリッド` か、直前に自動入力した値と同じ」場合だけ。アプリ一覧は初回にタブを開いた時に読み込み、読み込み中は `読み込み中…`、空なら `アプリが見つかりませんでした`。プリセットはカテゴリ見出しごとに glyph + 名前のボタンで並べる。ホットキー欄は readonly の input で、`keydown` を `preventDefault` し `acceleratorFromKeyEvent` が null 以外なら採用。`Backspace`/`Delete`（修飾なし）または `hotkey-clear` で消去。重複判定は他のグリッドの hotkey とパネル用ホットキー。focus で `suspendHotkeys(true)`、blur で `false`。保存で `saveConfig`、戻り値の `failedTileIds` にこのグリッドがあれば toast。

- [ ] **Step 4: 成功を確認** — Run: `npm run e2e && npx tsc --noEmit` / Expected: PASS

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: グリッドの登録ダイアログ"`

---

### Task 12: 設定ダイアログと書き出し・読み込み

**Files:**
- Create: `src/renderer/SettingsDialog.tsx`
- Modify: `src/renderer/App.tsx`, `Toolbar.tsx`
- Test: `tests/e2e/settings.spec.ts`

**Interfaces:**
- Consumes: `HotkeyInput`, `api.exportConfig`, `api.importConfig`, `PANEL_MIN`, `PANEL_MAX`
- Produces: data-testid `settings-dialog`, `settings-hotkey`（HotkeyInput）, `settings-size`（range, step 20）, `settings-size-value`, `settings-hide-on-blur`, `settings-hide-after-launch`, `settings-login`, `settings-export`, `settings-import`, `settings-close`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('opens from toolbar and from tray event; changes save immediately', async ({ page }) => {
  await openPanel(page, { config: configWith([]) }); await enterEdit(page);
  await page.getByTestId('toolbar-settings').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  await page.getByTestId('settings-hide-on-blur').uncheck();
  await page.getByTestId('settings-login').check();
  await page.getByTestId('settings-size').fill('400');
  await expect(page.getByTestId('settings-size-value')).toHaveText('400px');
  expect((await lastSaved(page)).settings).toMatchObject({ hideOnBlur:false, launchAtLogin:true, panelSize:400 });
  await page.getByTestId('settings-close').click();
  await emit(page, { type:'open-settings' });
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
});
test('panel hotkey must not clash with a tile hotkey', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a', hotkey:'Control+Alt+A' }]) }); await emit(page, { type:'open-settings' });
  await page.getByTestId('settings-hotkey').focus(); await page.keyboard.press('Control+Alt+A');
  await expect(page.getByTestId('hotkey-error')).toHaveText('ほかで使用中のホットキーです');
  expect((await lastSavedOrNull(page))?.settings.panelHotkey ?? 'Control+Alt+Space').toBe('Control+Alt+Space');
});
test('import replaces the layout and reports dropped tiles', async ({ page }) => {
  const imported = configWith([{ id:'z', x:40, y:40, w:10, h:10, label:'インポート' }]);
  await openPanel(page, { config: configWith([{ id:'a' }]), importResult: { ok:true, config: imported, dropped: 2 } });
  await emit(page, { type:'open-settings' }); await page.getByTestId('settings-import').click();
  await expect(page.getByTestId('toast')).toHaveText('読み込みました（2件の不正なグリッドを除外）');
  await expect(page.locator('[data-tile-id="z"]')).toBeVisible();
  expect((await lastSaved(page)).tiles.map(t => t.id)).toEqual(['z']);
});
test('failed import keeps the current layout', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a' }]), importResult: { ok:false, error:'JSONとして読み込めません' } });
  await emit(page, { type:'open-settings' }); await page.getByTestId('settings-import').click();
  await expect(page.getByTestId('toast')).toHaveText('読み込めませんでした: JSONとして読み込めません');
  await expect(page.locator('[data-tile-id="a"]')).toBeVisible();
  expect(await calls(page,'saveConfig')).toEqual([]);
});
test('cancelled import does nothing; export calls the API', async ({ page }) => {
  await openPanel(page, { config: configWith([{ id:'a' }]), importResult: null });
  await emit(page, { type:'open-settings' });
  await page.getByTestId('settings-import').click(); await page.getByTestId('settings-export').click();
  await expect.poll(() => calls(page,'exportConfig')).toHaveLength(1);
  await expect(page.getByTestId('toast')).toHaveCount(0);
});
```

- [ ] **Step 2: 失敗を確認** — Run: `npm run e2e -- tests/e2e/settings.spec.ts` / Expected: FAIL

- [ ] **Step 3: 実装** — 変更は即 `saveConfig`。サイズのスライダーは `input` 中は表示だけ更新し、`change` で保存（テストの `fill` は両方発火する）。書き出し成功時は toast `書き出しました`。読み込み成功時の toast は除外 0 件なら `読み込みました`。

- [ ] **Step 4: 成功を確認** — Run: `npm run e2e && npx tsc --noEmit` / Expected: PASS

- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat: 設定ダイアログと書き出し・読み込み"`

---

### Task 13: Windows 向けビルド・CI・使い方

**Files:**
- Modify: `package.json`（`build` セクションと scripts `dist:win`, `dist:win:installer`）
- Create: `.github/workflows/build-windows.yml`, `README.md`

**Interfaces:**
- Consumes: すべて

- [ ] **Step 1: electron-builder を設定**

devDeps `electron-builder`。`package.json` の `build`: `appId: com.mypanel.launcher`, `productName: MyPanel`, `directories.output: release`, `files: ["dist/**", "build/icon.png", "package.json"]`, `asarUnpack: ["node_modules/koffi/**"]`, `win.icon: build/icon.png`, `win.target: zip`, `win.signAndEditExecutable: false`（Linux で wine 無しにビルドするため）。scripts: `"dist:win": "npm run build && electron-builder --win zip --x64"`, `"dist:win:installer": "npm run build && electron-builder --win nsis portable --x64 --config.win.signAndEditExecutable=true"`。`build/icon.png` が `files` から読めるよう、`tray.ts` は `path.join(__dirname, '..', 'build', 'icon.png')` を使う（Task 8 の実装と揃える）。

- [ ] **Step 2: Linux から Windows 版をビルド** — Run: `npm run dist:win` / Expected: `release/MyPanel-<version>-win.zip` ができ、中に `MyPanel.exe` と `resources/app.asar.unpacked/node_modules/koffi` がある（`unzip -l` で確認）

- [ ] **Step 3: CI を書く** — `.github/workflows/build-windows.yml`: `on: [push, workflow_dispatch]`、`runs-on: windows-latest`、`actions/checkout@v4` → `actions/setup-node@v4`（node 22, cache npm）→ `npm ci` → `npx vitest run` → `npm run dist:win:installer` → `actions/upload-artifact@v4`（`release/*.exe`, name `MyPanel-windows`）。

- [ ] **Step 4: README を書く**（日本語）— 内容: できること / ダウンロード（Actions の成果物、または zip）/ 使い方（ホットキー、トレイ、編集モード、グリッドの作成・移動・サイズ変更・サイズ合わせ、登録の種類、呼び出し方、設定、書き出し・読み込み）/ 設定ファイルの場所（`%APPDATA%\MyPanel\config.json`）/ 開発者向け（`npm install`, `npm start`, `npm test`, `npm run e2e`, `npm run test:electron`）/ **Windows で確認してほしいこと**チェックリスト: パネル用ホットキーで表示・非表示、トレイのダブルクリック、アプリ一覧に日本語名が文字化けせず並ぶ・アイコンが出る、ストアアプリ（電卓）と通常アプリ（Chrome 等）の起動、起動済みアプリが前面に出る、各プリセット、日本語パスのファイル、グリッド専用ホットキー、ログイン時の自動起動。

- [ ] **Step 5: 全体確認** — Run: `npx tsc --noEmit && npx vitest run && npm run e2e && npm run test:electron` / Expected: すべて PASS

- [ ] **Step 6: Commit** — `git add -A && git commit -m "build: Windows 向けパッケージと CI、README"`
