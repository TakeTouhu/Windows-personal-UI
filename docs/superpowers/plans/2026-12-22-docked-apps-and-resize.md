# アプリの窓の貼り付け・ドラッグでの大きさ変更 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** パネルのウィンドウをドラッグで大きさ変更できるようにし、グリッドごとに「クリックで起動」か「パネル上に表示（本物のアプリの窓をグリッドに貼り付ける）」を選べるようにする。

**Architecture:** 計算と判断（大きさの比率、グリッドの画面上の位置、窓の照合、貼り付けの状態の移り変わり）は Windows に依存しない関数・クラスに置き、偽の Win32 API で単体テストする。Win32 の呼び出し（koffi）は `src/main/win/dockWindow.ts` の `WinApi` の後ろに閉じ込め、Windows の CI でメモ帳を使った結合テストを 1 本走らせる。本体（main）が貼り付けの持ち主で、画面（renderer）は「今は隠してほしい」と「状態の表示」だけを受け持つ。

**Tech Stack:** Electron 45、TypeScript strict、Preact 11、esbuild、vitest、Playwright、koffi。

**Spec:** `docs/superpowers/specs/2026-12-22-docked-apps-and-resize-design.md`（前提: `docs/superpowers/specs/2026-12-18-mypanel-redesign-design.md`）

## Global Constraints

- 画面の文言はすべて日本語。色は既存のトークン（`--c-*`）だけ。角はタイル 6px・操作部品 4px・ダイアログ 12px。
- パネルの横幅は 720〜1600px（`PANEL_MIN`/`PANEL_MAX`）。グリッドは 80×60 目盛りで 4:3。上下の帯の高さ `HEADER_H=168`・`FOOTER_H=40`、余白 `GRID_PAD=20`、タイルの内側 8px。
- 貼り付けは **オーナー（`GWLP_HWNDPARENT`）を使わない**。位置・重なり順・最小化をマイパネルが合わせる。
- 窓を隠すのは前面化しない最小化（`SW_SHOWMINNOACTIVE`）。**`SW_HIDE` は使わない**。戻すのは `SW_SHOWNOACTIVATE`。
- 窓の確認は 1 秒ごと（`DOCK_POLL_MS = 1000`）。起動した窓を待つのは最大 15 秒（`DOCK_START_TIMEOUT_MS = 15000`）。`SetWinEventHook` は使わない。
- 本体の窓のイベントからの追従処理は、ファイル・ネットワークを待たない（同期の Win32 呼び出しだけ）。
- `dock.closed`（利用者が閉じた）と `settings.panelSize`（ドラッグの結果）は本体が持ち主。画面から来た設定で上書きしない。
- 以前の版の config.json（`display` なし）は「クリックで起動」として読み、修理件数に数えない。
- Windows でしか動かない部分は README の「Windows で確認してほしいこと」に項目を足す。
- コミットメッセージは日本語、末尾に指定の 2 行（Co-Authored-By / Claude-Session）。

## Review Focus

1. **以前の版の config.json**（`display`・`dock` なし、`trigger` あり）→ 配置・呼び出し方そのまま、起動時に「直しました」を出さない。→ Task 1 にテスト
2. **貼り付け中・隠している間にマイパネルが異常終了**→ 窓は表示か最小化のまま残り（`SW_HIDE` を使わない）、次の起動で同じグリッドに貼り直す。→ Task 5・6 にテスト
3. **画面側が古い設定を保存**（窓を閉じた・ドラッグで大きさを変えた後に、画面が別の変更を保存）→ 本体の `dock.closed` と `panelSize` が消えない。→ Task 7 にテスト
4. **アプリの最小サイズがグリッドより大きい・見えない枠がある**→ 見える枠の左上をグリッドに合わせ、はみ出しのお知らせは貼り付けごとに 1 回だけ。→ Task 5 にテスト
5. **Win32 の呼び出しが失敗する**（管理者権限の窓、消えた窓、koffi の例外）→ 例外でパネルが止まらず、そのグリッドは `failed`／`closed` の表示になる。→ Task 5 にテスト

---

## File Structure

| ファイル | 役目 |
|---|---|
| `src/shared/types.ts` | `TileDisplay`・`DockPrefs`・`DockState` を追加、`Tile.display?`・`Tile.dock?` |
| `src/shared/dockable.ts`（新規） | 登録先が貼り付けられるか・その窓の見分け方（`dockability`） |
| `src/shared/presets.ts` | 「付箋」プリセット追加、`Preset.dock?` |
| `src/shared/config.ts` | `display`・`dock` の読み込みと修理 |
| `src/shared/windowFit.ts` | `resizeToRatio`（ドラッグ中の 4:3 維持）、`keepMainOwned`（本体が持ち主の値を保つ） |
| `src/shared/dockGeometry.ts`（新規） | `dockRect`（グリッドの画面上の位置、DIP）、`placeForFrame`（見えない枠の補正）、`overflows` |
| `src/main/win/dockWindow.ts`（新規） | `WinApi` と koffi の実装（Windows 以外は `null`） |
| `src/main/dockMatch.ts`（新規） | 窓の照合: `matchesIdentity`、`pickWindow`、`windowChoices` |
| `src/main/dock.ts`（新規） | `DockManager`（貼り付け・追従・隠す・閉じた検出・起動待ち・やめる・記録） |
| `src/main/panelWindow.ts` | 大きさ変更可能に、`will-resize`・`resized`、`toggle` に前面判定を渡せるように |
| `src/main/main.ts`・`src/main/ipc.ts`・`src/preload/*`・`src/shared/api.ts`・`src/shared/ipc.ts` | 組み込み、IPC 追加 |
| `src/renderer/TileDialog.tsx` | 「表示のしかた」「使う窓」 |
| `src/renderer/TileView.tsx`・`Panel.tsx`・`App.tsx`・`styles.css` | 貼り付けタイルの表示、隠してほしい合図、状態イベント |

---

### Task 1: 表示のしかたと、貼り付けられる登録先

**Files:**
- Modify: `src/shared/types.ts`, `src/shared/presets.ts`, `src/shared/config.ts`
- Create: `src/shared/dockable.ts`
- Test: `tests/unit/dockable.test.ts`（新規）, `tests/unit/config.test.ts`, `tests/unit/presets.test.ts`

**Interfaces:**
- Produces:
  - `export type TileDisplay = 'launch' | 'dock'`
  - `export interface DockPrefs { window?: string; closed?: boolean }`
  - `Tile` に `display?: TileDisplay; dock?: DockPrefs`
  - `export type DockState = 'docked' | 'starting' | 'closed' | 'missing' | 'failed' | 'taken'`
  - `export const displayOf = (t: Tile): TileDisplay => t.display ?? 'launch'`（`types.ts`）
  - `export interface DockIdentity { aumids: string[]; exes: string[] }` — `exes` は小文字の exe ファイル名（パスなし）
  - `export type Dockability = { ok: true; id: DockIdentity } | { ok: false; reason: string }`
  - `export function dockability(target: Target | null): Dockability`（`dockable.ts`）
  - `Preset` に `dock?: DockIdentity`

- [ ] **Step 1: 失敗するテストを書く**（`tests/unit/dockable.test.ts`）
  - `dockability({kind:'app', appId:'A!b', name:'A', exePath:'C:\\X\\App.EXE'})` → `{ok:true, id:{aumids:['A!b'], exes:['app.exe']}}`
  - `exePath` なしのアプリ → `exes: []`
  - `{kind:'path', path:'D:\\tools\\foo.exe'}` → `{ok:true, id:{aumids:[], exes:['foo.exe']}}`。`.txt` やフォルダーのパス → `ok:false`、reason `'ファイルやフォルダーはパネル上に表示できません'`
  - `{kind:'url', ...}` → reason `'URL はパネル上に表示できません'`
  - プリセット `calc`/`notepad`/`paint`/`sticky-notes` → `ok:true`（`calc` の aumids に `'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App'`、exes に `'calculatorapp.exe'` と `'calc.exe'`）
  - `snip` → reason `'画面の切り取りは窓を持たないため、パネル上に表示できません'`
  - `cmd`/`powershell`/`terminal` → reason `'ターミナルのタブとして開くため、パネル上に表示できません'`
  - その他の管理ツール（`taskmgr` など）→ reason `'管理者の権限で動くため、パネル上に表示できません'`
  - 設定ページ → `'設定のページはパネル上に表示できません'`、フォルダー → `'フォルダーはパネル上に表示できません'`、`lock` → `'窓を持たない操作のため、パネル上に表示できません'`
  - `null` → `ok:false`, reason `'登録先を選んでください'`
- [ ] **Step 2: config のテストを足す**（`tests/unit/config.test.ts`）
  - `display` のない以前のタイル → `display` は `undefined`、`repaired` は 0
  - `{display:'dock', dock:{window:'メモ', closed:true}, target: calc}` → そのまま残る
  - `{display:'dock', target: url}` → `display` が消え（launch 扱い）、`repaired` が 1
  - `{display:'dock', dock:{window: 5, closed:'yes'}}` → `dock` は `{}`（不正な項目だけ落とす、修理件数 +1）
  - `{display:'launch', dock:{closed:true}}` → `dock` は落とす（修理件数に数えない）
  - プリセット: `sticky-notes` が「ツール」にあり、ラベル `'付箋'`、symbol `'sticky_note_2'`、command は `explorer.exe shell:AppsFolder\\Microsoft.MicrosoftStickyNotes_8wekyb3d8bbwe!App`
- [ ] **Step 3: 実行して失敗を確認** — Run: `npx vitest run tests/unit/dockable.test.ts tests/unit/config.test.ts tests/unit/presets.test.ts` / Expected: FAIL（`dockability` がない、`sticky-notes` がない）
- [ ] **Step 4: 実装**
  - `types.ts` に型と `displayOf`。
  - `presets.ts`: `tool()` に `dock` を渡せるようにし、`calc`（aumids 電卓、exes `calculatorapp.exe`,`calc.exe`）・`notepad`（`Microsoft.WindowsNotepad_8wekyb3d8bbwe!App`、`notepad.exe`）・`paint`（`Microsoft.Paint_8wekyb3d8bbwe!App`、`mspaint.exe`）・新規 `sticky-notes`（aumids ストア版、exes `microsoft.notes.exe`）に付ける。
  - `dockable.ts`: 上の表のとおり。プリセットの reason はカテゴリと id から決める（`cmd`/`powershell`/`terminal` は id で判定）。
  - `config.ts` の `parseTile`: `display==='dock'` は `dockability(target).ok` のときだけ残す。`dock` は `display==='dock'` のときだけ、`window` は文字列、`closed` は boolean のものだけ残す。
- [ ] **Step 5: 実行して成功を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS
- [ ] **Step 6: Commit** — `git commit -m "feat: グリッドの表示のしかたと、パネル上に表示できる登録先"`

---

### Task 2: ウィンドウをドラッグで大きさ変更

**Files:**
- Modify: `src/shared/windowFit.ts`, `src/main/panelWindow.ts`, `src/shared/api.ts`, `src/renderer/App.tsx`, `src/renderer/SettingsDialog.tsx`（表示の同期のみ）
- Test: `tests/unit/windowFit.test.ts`, `tests/unit/panelController.test.ts`, `tests/e2e/settings.spec.ts`, `tests/electron/smoke.spec.ts`

**Interfaces:**
- Consumes: `windowSize`, `placeWindow`（既存）
- Produces:
  - `export type ResizeEdge = 'bottom' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'`
  - `export function resizeToRatio(next: Box, edge: ResizeEdge, cur: Box, zoom: number, workArea: Box): Box`（`windowFit.ts`）
  - `PanelController.onResized(cb: (panelSize: number) => void): void` — ドラッグを終えたときの CSS 横幅
  - `PanelEvent` に `{ type: 'panel-size'; panelSize: number }`

- [ ] **Step 1: 失敗するテストを書く**（`windowFit.test.ts`）
  - 右辺を 1200 にドラッグ（zoom 1）→ 幅 1200、高さ `windowSize(1200).height`、x・y は元のまま
  - 左辺・左上: 右端・下端（左上は右下）が動かない
  - 下辺: 高さから幅を逆算（高さ `windowSize(1000).height` → 幅 1000）
  - 600 にしようとすると 720、2000 にしようとすると 1600
  - 作業領域 1280×680 では、高さが 680 を超えない最大の幅で止まる
  - zoom 0.8: 幅 800（DIP）→ CSS 幅 1000 として高さ `windowSize(1000).height * 0.8`（丸め）
- [ ] **Step 2: panelController のテストを足す** — 偽の窓に `will-resize`（`preventDefault` を記録、`setBounds` を記録）を emit すると `resizeToRatio` の結果で `setBounds` が呼ばれる。`resized` を emit すると `onResized` に `Math.round(width / zoom)` が渡る。`apply()` が `setResizable(false)` を呼ばない。
- [ ] **Step 3: e2e** — `__emit({type:'panel-size', panelSize: 1200})` の後、設定ダイアログの横幅の表示が `1200px`。その後に別の設定を変えて保存すると `saveConfig` の `panelSize` が 1200。
- [ ] **Step 4: 実行して失敗を確認** — Run: `npx vitest run tests/unit/windowFit.test.ts tests/unit/panelController.test.ts && npm run build && npx playwright test tests/e2e/settings.spec.ts` / Expected: FAIL
- [ ] **Step 5: 実装**
  - `resizeToRatio`: 端の種類から CSS 幅を決め、`[PANEL_MIN, PANEL_MAX]` と作業領域に収まる最大値で挟み、高さは `windowSize`×zoom。`left` を含む端は右端固定、`top` を含む端は下端固定。整数に丸める。
  - `createPanelWindow`: `resizable: true`、`minWidth`/`minHeight` は付けない（比率の計算で守る）。
  - `PanelController`: `will-resize` で `preventDefault()` して `resizeToRatio` の結果を `setBounds`（作業領域は `screen.getDisplayMatching(bounds).workArea`）。`resized` で `onResized` を呼ぶ。`apply()` から `setResizable` の切り替えを消す。
  - `main.ts`: `onResized` で `panelSize` を保存し、`controller.apply` で合わせ直し、`{type:'panel-size'}` を送る。
  - `App.tsx`: `panel-size` を受けたら `config.settings.panelSize` を更新（保存はしない）。
- [ ] **Step 6: Electron smoke** — 起動後 `isResizable()` が true。
- [ ] **Step 7: 実行して成功を確認** — Run: `npx tsc --noEmit && npx vitest run && npm run e2e && npm run test:electron` / Expected: PASS
- [ ] **Step 8: Commit** — `git commit -m "feat: パネルのウィンドウをドラッグで大きさ変更（4:3 を保つ）"`

---

### Task 3: グリッドの画面上の位置と、見えない枠の補正

**Files:**
- Create: `src/shared/dockGeometry.ts`
- Test: `tests/unit/dockGeometry.test.ts`（新規）

**Interfaces:**
- Consumes: `HEADER_H`, `GRID_PAD`, `GRID_W`, `GRID_H`, `Box`
- Produces:
  - `export const TILE_INSET = 8`
  - `export function dockRect(tile: Rect, win: Box, zoom: number): Box` — グリッドの見た目の枠（DIP、画面の座標）
  - `export function placeForFrame(want: Box, windowRect: Box, frame: Box): Box` — 見える枠（`frame`）が `want` に合うように、`SetWindowPos` に渡す窓の矩形を返す（見えない余白を足す）
  - `export function overflows(want: Box, frame: Box, tolerance?: number): boolean`（既定の許容 2px）

- [ ] **Step 1: 失敗するテストを書く**
  - `dockRect({x:0,y:0,w:20,h:20}, {x:100,y:50,width:960,height:938}, 1)`: グリッド幅 920 → 1 目盛り 11.5px → x = 100+20+8、y = 50+168+20+8、幅・高さ = 230−16（四捨五入）
  - zoom 0.5 では各値が半分（窓の位置は DIP のまま足す）
  - `placeForFrame`: 窓 `{0,0,500,400}`・見える枠 `{7,0,486,393}`（左右下 7px の見えない枠）で `want {100,100,300,200}` → `{93,100,314,207}`
  - `overflows`: 見える枠が `want` より 3px 以上大きいと true、2px 以内は false
- [ ] **Step 2: 実行して失敗を確認** — Run: `npx vitest run tests/unit/dockGeometry.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装**（純粋関数のみ）
- [ ] **Step 4: 実行して成功を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: 貼り付ける窓の位置の計算"`

---

### Task 4: Win32 の窓操作（WinApi）と Windows での結合テスト

**Files:**
- Create: `src/main/win/dockWindow.ts`, `src/main/dockMatch.ts`
- Test: `tests/unit/dockMatch.test.ts`（新規）, `tests/unit/dockWindow.win.test.ts`（新規、Windows 以外はスキップ）

**Interfaces:**
- Produces（`dockWindow.ts`）:
  - `export type Hwnd = bigint`
  - `export interface WinInfo { hwnd: Hwnd; pid: number; exe: string | null; aumid: string | null; title: string; minimized: boolean; maximized: boolean }` — `exe` はフルパス
  - `export interface PxBox { x: number; y: number; width: number; height: number }`（物理画素）
  - `export interface WinApi { list(): WinInfo[]; exists(h: Hwnd): boolean; rect(h: Hwnd): PxBox | null; frame(h: Hwnd): PxBox | null; place(h: Hwnd, r: PxBox): boolean; raise(h: Hwnd): void; minimize(h: Hwnd): void; restore(h: Hwnd): void; setTopmost(h: Hwnd, on: boolean): void; activate(h: Hwnd): void; foreground(): Hwnd | null }`
  - `export function loadWinApi(): WinApi | null` — Windows 以外・読み込み失敗は `null`
- Produces（`dockMatch.ts`）:
  - `export function matchesIdentity(w: WinInfo, id: DockIdentity): boolean`
  - `export function windowChoices(all: WinInfo[], id: DockIdentity): WinInfo[]`
  - `export function pickWindow(all: WinInfo[], id: DockIdentity, prefs: DockPrefs | undefined, taken: Set<Hwnd>, remembered: Hwnd | null): WinInfo | null`

- [ ] **Step 1: 失敗するテストを書く**（`dockMatch.test.ts`）
  - `matchesIdentity`: aumid は大文字小文字を無視して一致、exe はファイル名で一致（`C:\\Program Files\\WindowsApps\\...\\CalculatorApp.exe` が `calculatorapp.exe` に一致）、どちらも違えば false
  - `windowChoices`: 一致する窓だけ、タイトルが空の窓は除く
  - `pickWindow`: ①`remembered` が一致して未使用ならそれ ②`prefs.window` があればタイトルが一致する未使用の窓 ③未使用の最初の一致。`taken` の窓は選ばない。`prefs.window` があるのに一致するタイトルがなければ `null`
- [ ] **Step 2: Windows 結合テストを書く**（`dockWindow.win.test.ts`、`describe.skipIf(process.platform !== 'win32')`）
  - `notepad.exe` を `spawn` し、10 秒以内に `list()` に `exe` が `notepad.exe` で終わる窓が出る（出なければ `ctx.skip()` し「デスクトップのない環境」と出す）
  - `place(h, {x:100,y:100,width:500,height:400})` 後、`frame(h)` が見える枠 ±10px 以内
  - `minimize` → `list()` の `minimized` が true、`restore` → false
  - 後片付けでプロセスを終了
- [ ] **Step 3: 実行して失敗を確認** — Run: `npx vitest run tests/unit/dockMatch.test.ts` / Expected: FAIL（モジュールがない）。Windows テストはここではスキップされることを確認
- [ ] **Step 4: 実装**
  - `dockMatch.ts`: 上のとおり（純粋関数）。
  - `dockWindow.ts`: koffi で user32・kernel32・dwmapi・shell32 を読み込む。HWND は `intptr_t` で受け渡す（`bigint`）。
    - `list`: `EnumWindows` で、見える（または最小化された）・オーナーなし・`WS_EX_TOOLWINDOW` なし・クローク（`DWMWA_CLOAKED`）されていない窓。exe は `QueryFullProcessImageNameW`、aumid は `SHGetPropertyStoreForWindow`→`PKEY_AppUserModel_ID`、取れなければプロセスの `GetApplicationUserModelId`。ストアアプリの `ApplicationFrameWindow` は、子の `CoreWindow` のプロセスの exe を使う。
    - `place`: `SetWindowPos(h, 0, …, SWP_NOZORDER|SWP_NOACTIVATE|SWP_NOOWNERZORDER)`。最大化中なら先に `ShowWindow(SW_RESTORE)`。戻り値を返す。
    - `frame`: `DwmGetWindowAttribute(DWMWA_EXTENDED_FRAME_BOUNDS)`、失敗したら `GetWindowRect`。
    - `raise`: `SetWindowPos(h, HWND_TOP, 0,0,0,0, SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE)`。
    - `minimize`: `ShowWindow(SW_SHOWMINNOACTIVE)`。`restore`: `ShowWindow(SW_SHOWNOACTIVATE)`。`setTopmost`: `HWND_TOPMOST`/`HWND_NOTOPMOST`。`activate`: `focusWindow.ts` の `bringToFront` を使う。
    - すべての呼び出しを try/catch し、失敗は `null`/`false`/何もしない。
- [ ] **Step 5: 実行して成功を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS（Windows テストはスキップ）
- [ ] **Step 6: Commit** — `git commit -m "feat: Windows の窓を探して動かす仕組み"`

---

### Task 5: DockManager — 貼り付け・追従・隠す・閉じた検出・やめる

**Files:**
- Create: `src/main/dock.ts`
- Test: `tests/unit/dock.test.ts`（新規）

**Interfaces:**
- Consumes: `WinApi`, `pickWindow`, `matchesIdentity`, `dockability`, `dockRect`, `placeForFrame`, `overflows`, `displayOf`
- Produces:
  - `export interface PanelGeom { bounds: Box; zoom: number; minimized: boolean; alwaysOnTop: boolean }`
  - `export interface DockRecord { tileId: string; hwnd: string; pid: number; original: PxBox | null }`
  - `export interface DockDeps { win: WinApi; launch(target: Target): Promise<LaunchResult>; now(): number; toScreen(r: Box): PxBox; setClosed(tileId: string, closed: boolean): void; records: { load(): DockRecord[]; save(r: DockRecord[]): void }; emit(states: Record<string, DockState>, notice: string | null): void }`
  - `export class DockManager { constructor(deps: DockDeps); update(tiles: Tile[], geom: PanelGeom): void; setBlocked(blocked: boolean): void; onPanelFocus(): void; onMinimize(): void; onRestore(): void; tick(): void; focusTile(tileId: string): Promise<LaunchResult>; ownsForeground(): boolean; releaseAll(): void; states(): Record<string, DockState> }`
  - 定数 `DOCK_POLL_MS = 1000`、`DOCK_START_TIMEOUT_MS = 15000`

この Task では「すでに開いている窓」を貼り付ける場合だけを扱う（起動して待つのは Task 6）。偽の `WinApi` は窓の一覧・位置・最小化を配列で持ち、呼び出しを記録する。

- [ ] **Step 1: 失敗するテストを書く**（`dock.test.ts`）
  - **貼り付け**: 電卓の窓がある状態で `update([電卓タイル(display:'dock')], geom)` → `place` が `placeForFrame(toScreen(dockRect(...)), rect, frame)` で呼ばれ、状態 `docked`、`records.save` に元の位置が入る
  - **追従**: `geom.bounds` を動かして `update` → 新しい位置で `place`
  - **重なり順**: `onPanelFocus()` → 貼り付けた窓すべてに `raise`
  - **最小化**: `onMinimize()` → `minimize`、`onRestore()` → `restore` と `place` と `raise`
  - **隠す**: `setBlocked(true)` → `minimize`（`SW_HIDE` に当たる呼び出しは存在しない）、`setBlocked(false)` → `restore`+`place`+`raise`。ブロック中の `update` は `place` しない
  - **常に手前**: `alwaysOnTop: true` → `setTopmost(h, true)`、false に戻すと `setTopmost(h, false)`
  - **動かされた・最大化された**: 偽の窓の位置をずらして `tick()` → `place` で戻す。`maximized: true` でも同じ
  - **閉じられた**: 窓を一覧から消して `tick()` → 状態 `closed`、`setClosed(id, true)`。`dock.closed: true` のタイルは `update` しても貼り付けない
  - **はみ出し**: `frame` が `want` より大きい窓 → `emit` の notice が `'電卓はグリッドより大きいため、はみ出しています'`。次の `update` では notice は `null`（同じ貼り付けでは 1 回だけ）
  - **やめる**: タイルを `display:'launch'` にして `update` → `setTopmost(h,false)`（付けていた場合）・`restore`・元の位置へ `place`。`releaseAll()` も同じで、`records.save([])`
  - **2 つのグリッドに同じ窓**: 後のタイルは `taken`
  - **失敗**: `place` が false・例外 → 状態 `failed`、他のタイルの処理は続く
  - **異常終了からの復帰**: `records.load()` に前回の `hwnd`・`pid` があり、その窓が最小化のまま残っている → `restore` して同じグリッドに貼る（元の位置は前回の記録を引き継ぐ）
  - **ownsForeground**: `foreground()` が貼り付けた窓なら true
  - **focusTile**: 貼り付け中なら `activate(h)` して `{ok:true, focused:true}`
- [ ] **Step 2: 実行して失敗を確認** — Run: `npx vitest run tests/unit/dock.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装** — タイルごとの状態を `Map<tileId, { hwnd, state, original, noticed }>` で持つ。`update` はタイル一覧と geom を覚え、差分で貼る・やめる・置き直す。`tick` は存在・位置・最大化を確かめる。状態が変わったときだけ `emit`。Win32 の呼び出しはすべて try/catch。
- [ ] **Step 4: 実行して成功を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: アプリの窓をグリッドに貼り付けて、パネルに合わせて動かす"`

---

### Task 6: 起動して新しい窓を待つ・使う窓の一覧

**Files:**
- Modify: `src/main/dock.ts`
- Test: `tests/unit/dock.test.ts`

**Interfaces:**
- Produces:
  - `DockManager.choices(target: Target): { title: string }[]` — 登録ダイアログの「使う窓」の一覧（`windowChoices` のタイトル、重複は 1 つに）
  - `DockManager.focusTile` が `closed`/`missing` のタイルを起動する（`setClosed(id,false)` してから）

- [ ] **Step 1: 失敗するテストを書く**
  - **新しい窓**: `prefs.window` なし、電卓の窓がまだない → `update` で `launch` が 1 回、状態 `starting`。偽の一覧に電卓の窓を足して `tick()` → `docked`
  - **既存の窓を持っていかない**: 一致する窓 A が既にある状態で起動 → 起動後に現れた窓 B を貼る（A ではない）
  - **1 つしか窓を持たないアプリ**: 起動しても新しい窓が現れず、`now()` を 2 秒進めて `tick()`、既存の窓 A が `foreground()` → A を貼る
  - **時間切れ**: 15 秒以内に窓が出ない → `failed`、notice `'電卓の窓が見つかりませんでした'`
  - **起動の失敗**: `launch` が `{ok:false,error:'x'}` → `failed`、notice `'電卓を起動できませんでした: x'`
  - **選んだ窓**: `prefs.window: 'メモ1'` → 起動せずタイトル一致の窓を貼る。なければ `missing`（起動しない）
  - **closed のタイル**: `update` では起動しない。`focusTile` で `setClosed(id,false)`、起動、`starting`
  - **パネル最小化中・ブロック中**は起動しない（戻ったときに起動）
  - `choices(target)`: 一致する窓のタイトル、同じタイトルは 1 つ
- [ ] **Step 2: 実行して失敗を確認** — Run: `npx vitest run tests/unit/dock.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装** — 起動前に一致する窓の hwnd を控え、`tick` ごとに控えにない一致する窓を探す。2 秒（`DOCK_REUSE_AFTER_MS = 2000`）過ぎて新しい窓がなく、一致する未使用の既存の窓が前面ならそれを使う。15 秒で `failed`。
- [ ] **Step 4: 実行して成功を確認** — Run: `npx vitest run && npx tsc --noEmit` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: 貼り付けるアプリを起動して、新しく開いた窓を待つ"`

---

### Task 7: 本体への組み込み

**Files:**
- Modify: `src/main/main.ts`, `src/main/ipc.ts`, `src/main/panelWindow.ts`, `src/preload/*.ts`, `src/shared/api.ts`, `src/shared/ipc.ts`, `src/shared/windowFit.ts`
- Test: `tests/unit/windowFit.test.ts`, `tests/unit/panelController.test.ts`, `tests/electron/smoke.spec.ts`

**Interfaces:**
- Consumes: `DockManager`, `loadWinApi`, `resizeToRatio`
- Produces:
  - `PanelApi.setDockBlocked(blocked: boolean): void`（IPC `panel:dock-blocked`）
  - `PanelApi.listDockWindows(target: Target): Promise<{ title: string }[]>`（IPC `panel:dock-windows`）
  - `PanelEvent` に `{ type: 'dock-state'; states: Record<string, DockState>; notice: string | null }`
  - `PanelApi.launch(tileId)` は貼り付けタイルでは `DockManager.focusTile`
  - `export function keepMainOwned(fromRenderer: Config, main: Config): Config`（`windowFit.ts`。`keepMainPosition` を置き換え: `windowPosition` と、各タイルの `dock.closed` を本体の値に。`panelSize` は Task 2 の `panel-size` イベントで画面側も最新になるので、画面側の値を採る）
  - `PanelController.toggle(extraFocused?: () => boolean)`

- [ ] **Step 1: 失敗するテストを書く**
  - `keepMainOwned`: 画面側のタイルに `dock.closed` がなく本体側に `true` → 結果は `true`。画面側で消したタイル・新しいタイルはそのまま。位置は本体の値
  - `toggle(() => true)` は前面にあるとみなして最小化する
  - Electron smoke: `window.panelApi.setDockBlocked` と `listDockWindows` が存在し、Linux では `listDockWindows` が `[]` を返す
- [ ] **Step 2: 実行して失敗を確認** — Run: `npx vitest run tests/unit/windowFit.test.ts tests/unit/panelController.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装**
  - `main.ts`: `loadWinApi()` があれば `DockManager` を作る（なければ何もしない空の実装）。`toScreen` は `screen.dipToScreenRect(win, r)`。`records` は `userData/docked.json`（読み書き失敗は無視）。`setClosed` は `config` のタイルの `dock.closed` を変えて保存し、`emit` で画面に状態を送る。
  - 窓のイベント: `move`/`resize` → `update`（ジオメトリを渡す）、`focus` → `onPanelFocus`、`minimize`/`restore` → `onMinimize`/`onRestore`。`setInterval(tick, DOCK_POLL_MS)`（貼り付けタイルがないときは止める）。`applyConfig` の後と `ready-to-show` の後に `update`。
  - 終了: `app.on('before-quit')` と `win.on('session-end')` で `releaseAll()`。
  - `launchTile`: `displayOf(tile)==='dock'` なら `dock.focusTile(id)`（パネルも `restore`）。
  - ホットキーの `togglePanel` は `controller.toggle(() => dock.ownsForeground())`。
- [ ] **Step 4: 実行して成功を確認** — Run: `npx tsc --noEmit && npx vitest run && npm run e2e && npm run test:electron` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: 貼り付けを本体に組み込む"`

---

### Task 8: 登録ダイアログの「表示のしかた」と「使う窓」

**Files:**
- Modify: `src/renderer/TileDialog.tsx`, `src/renderer/styles.css`, `tests/e2e/fixtures.ts`
- Test: `tests/e2e/tile-dialog.spec.ts`

**Interfaces:**
- Consumes: `dockability`, `PanelApi.listDockWindows`, `TileDisplay`, `DockPrefs`
- Produces: testid `display-launch`, `display-dock`（role tab, aria-selected）、`dock-reason`、`dock-note`、`dock-window-new`、`dock-window-item`（`data-title`）、選択中は aria-pressed

- [ ] **Step 1: fixtures** — モックに `setDockBlocked`（記録）と `listDockWindows`（`opts.dockWindows ?? []` を返し記録）を足す。
- [ ] **Step 2: 失敗するテストを書く**
  - 既存のタイル（display なし）を開くと「クリックで起動」が選ばれ、呼び出し方とホットキーが見える
  - 電卓を選んで「パネル上に表示」→ 呼び出し方が消え、ホットキーは残り、`dock-note` に「アプリの窓をこのグリッドの位置に置きます。アプリにはそれぞれ最小の大きさがあり、グリッドより大きい場合ははみ出します。」
  - 「使う窓」: 先頭 `dock-window-new`「新しく開いた窓」が選択中。`dockWindows: [{title:'メモ1'},{title:'メモ2'}]` のとき 2 件出る。「メモ2」を選んで保存 → `saveConfig` のタイルが `{display:'dock', dock:{window:'メモ2'}}`、`trigger` は元のまま
  - 「新しく開いた窓」で保存 → `dock: {}`
  - タスクマネージャーを選ぶと `display-dock` が押せず（aria-disabled）、`dock-reason` が「管理者の権限で動くため、パネル上に表示できません」。「パネル上に表示」を選んだ後に URL タブへ切り替えると「クリックで起動」に戻る
  - 「パネル上に表示」で保存した既存の `dock.closed: true` は、保存後も `true` のまま（ダイアログが消さない）
- [ ] **Step 3: 実行して失敗を確認** — Run: `npm run build && npx playwright test tests/e2e/tile-dialog.spec.ts` / Expected: FAIL
- [ ] **Step 4: 実装** — 「呼び出し方」の上に「表示のしかた」のタブ（ダイアログの `.tabs` と同じ見た目）。登録先が変わるたびに `dockability` を計算し、不可なら launch に戻して理由を出す。「パネル上に表示」のときは `listDockWindows(target)` を呼んで一覧を出す（`ItemIcon` で登録先のアイコン）。
- [ ] **Step 5: 実行して成功を確認** — Run: `npm run build && npx playwright test tests/e2e/tile-dialog.spec.ts && npx tsc --noEmit` / Expected: PASS
- [ ] **Step 6: Commit** — `git commit -m "feat: 登録ダイアログで「クリックで起動」と「パネル上に表示」を選べるように"`

---

### Task 9: 貼り付けタイルの表示と、隠してほしい合図

**Files:**
- Modify: `src/renderer/App.tsx`, `src/renderer/Panel.tsx`, `src/renderer/TileView.tsx`, `src/renderer/styles.css`
- Test: `tests/e2e/dock-tiles.spec.ts`（新規）

**Interfaces:**
- Consumes: `PanelEvent` の `dock-state`、`PanelApi.setDockBlocked`、`PanelApi.launch`
- Produces: testid `dock-placeholder`（`data-state`）、`dock-open`（「開く」）、`dock-status`

- [ ] **Step 1: 失敗するテストを書く**
  - 貼り付けタイルは `dock-placeholder` を出す。状態の文言: `starting`「起動しています…」、`closed`「閉じられています」、`missing`「窓が見つかりません」、`failed`「表示できませんでした」、`taken`「この窓は別のグリッドに表示中です」、`docked` は名前だけ
  - `closed`/`missing`/`failed` では `dock-open`「開く」が出て、押すと `launch(id)`。`dock-open` を押してもドラッグ・選択は始まらない（`data-no-gesture`）
  - 貼り付けタイルのダブルクリックは `launch` を呼ばない（`docked` のとき）
  - `__emit({type:'dock-state', states:{a:'docked'}, notice:'電卓はグリッドより大きいため、はみ出しています'})` → 下の帯にその文言
  - 隠してほしい合図: 起動直後 `setDockBlocked(false)`。編集モードに入ると `true`、完了で `false`。登録ダイアログ・設定・サイズ合わせのメニューを開くと `true`、閉じると `false`。同じ値は続けて送らない
  - 検索で絞り込んでも `setDockBlocked` は呼ばれない
- [ ] **Step 2: 実行して失敗を確認** — Run: `npm run build && npx playwright test tests/e2e/dock-tiles.spec.ts` / Expected: FAIL
- [ ] **Step 3: 実装** — `App.tsx` で `blocked = mode==='edit' || !!dialogTileId || settingsOpen || match !== null` を effect で送る（前回と同じなら送らない）。`dock-state` を受けて state に持ち、notice は `info()` で出す。`TileView` は `displayOf(tile)==='dock'` のとき placeholder を描く（アイコン・名前・状態・「開く」）。`Panel.tsx` のダブルクリック／クリックの起動から貼り付けタイルを外す。
- [ ] **Step 4: 実行して成功を確認** — Run: `npx tsc --noEmit && npx vitest run && npm run e2e` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: パネル上に表示するグリッドの見た目と状態"`

---

### Task 10: README・Windows での確認項目・全体の確認

**Files:**
- Modify: `README.md`, `.github/workflows/build-windows.yml`（必要なら）
- Create: `docs/screenshots/dock-dialog.png`

- [ ] **Step 1: スクリーンショット** — 「パネル上に表示」を選んだ登録ダイアログを `docs/screenshots/dock-dialog.png` に保存（deviceScaleFactor 2、モックのデータ）。
- [ ] **Step 2: README** — 使い方に「ウィンドウの大きさ」「パネル上に表示」（選べる登録先・選べない理由・使う窓・閉じたとき・編集中とダイアログ中は隠れる・最小化中はタスクバーにボタンが残る）。制限: 付箋の各メモのタイトルが同じだと、どのメモが来るかは毎回同じとは限らない／Windows 11 のメモ帳はタブで開くことがあり、新しい窓にならない場合がある／OneNote 版の付箋は「アプリ」から登録する。Windows で確認してほしいこと: ドラッグでの大きさ変更（4 辺・4 隅、4:3、次回も同じ大きさ）、電卓・付箋（ストア版／OneNote 版）・メモ帳・ペイントの貼り付け、見える枠がグリッドに合う、パネルの移動・大きさ変更・最小化・復帰・前面化への追従、編集モード・ダイアログ中に隠れる、窓を閉じたら「開く」、窓をずらす・最大化すると戻る、タスクマネージャーは選べない、マイパネルを終了すると窓が元の位置に戻る、タスクマネージャーでマイパネルを強制終了しても窓が残り、次の起動で貼り直される、拡大率の違う 2 台のモニター。
- [ ] **Step 3: 全体の確認** — Run: `npx tsc --noEmit && npx vitest run && npm run e2e && npm run test:electron && npm run dist:win` / Expected: すべて PASS、zip ができる
- [ ] **Step 4: Commit と push、Windows CI の確認** — `git commit -m "docs: パネル上に表示とドラッグでの大きさ変更の説明、Windows での確認項目"`。push 後、Windows CI で `dockWindow.win.test.ts` が通ったか、スキップされたか（理由）を確認して記録する。
