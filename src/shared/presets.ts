export type Command = { type: 'uri'; uri: string } | { type: 'exec'; file: string; args: string[] };

export type PresetCategory = '設定' | '管理ツール' | 'フォルダ' | 'ツール' | '操作';

/** Electron の app.getPath に渡せる、実際の場所があるフォルダーの名前 */
export type KnownFolder = 'home' | 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';

export interface Preset {
  id: string;
  label: string;
  category: PresetCategory;
  command: Command;
  /** アイコンが取れないときの記号（Material Symbols の名前） */
  symbol: string;
  /** タイルの種類ラベル。フォルダーは DIR、標準ツールは APP、ほかは SYS */
  kind: 'SYS' | 'DIR' | 'APP';
  /** Windows のシェルにアイコンを問い合わせる名前の候補（先頭から試す）。C:\Windows は実際の SystemRoot に置き換えて使う */
  iconSources: string[];
  /** Windows 標準のショートカットキー（表示用） */
  shortcut?: string;
  /** 実際の場所があるフォルダー */
  folder?: KnownFolder;
  /** パネル上に表示できるとき、その窓の見分け方 */
  dock?: DockIdentity;
}

/** 窓の見分け方。aumids は AppUserModelID、exes は小文字の exe ファイル名（パスなし） */
export interface DockIdentity {
  aumids: string[];
  exes: string[];
}

const uri = (u: string): Command => ({ type: 'uri', uri: u });
const exec = (file: string, args: string[] = []): Command => ({ type: 'exec', file, args });

const SYS32 = 'C:\\Windows\\System32\\';
const SETTINGS_APP = 'shell:AppsFolder\\windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel';
const store = (aumid: string) => `shell:AppsFolder\\${aumid}`;
const CALC = 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App';
const NOTEPAD = 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App';
const PAINT = 'Microsoft.Paint_8wekyb3d8bbwe!App';
const STICKY = 'Microsoft.MicrosoftStickyNotes_8wekyb3d8bbwe!App';

type Extra = Pick<Preset, 'shortcut' | 'folder' | 'dock'>;

function settings(id: string, label: string, symbol: string, page: string, extra: Extra = {}): Preset {
  return { id, label, category: '設定', command: uri(`ms-settings:${page}`), symbol, kind: 'SYS', iconSources: [SETTINGS_APP], ...extra };
}
function admin(id: string, label: string, symbol: string, command: Command, iconSources: string[], extra: Extra = {}): Preset {
  return { id, label, category: '管理ツール', command, symbol, kind: 'SYS', iconSources, ...extra };
}
function folder(id: string, label: string, symbol: string, shellName: string | null, extra: Extra = {}): Preset {
  const args = shellName ? [shellName] : [];
  return { id, label, category: 'フォルダ', command: exec('explorer.exe', args), symbol, kind: 'DIR', iconSources: [shellName ?? 'C:\\Windows\\explorer.exe'], ...extra };
}
function tool(id: string, label: string, symbol: string, command: Command, iconSources: string[], extra: Extra = {}): Preset {
  return { id, label, category: 'ツール', command, symbol, kind: 'APP', iconSources, ...extra };
}

/** Windows の機能のプリセット。誤クリックで危険な操作（シャットダウン等）は入れない。 */
export const PRESETS: Preset[] = [
  settings('settings-home', '設定', 'settings', '', { shortcut: 'Win + I' }),
  settings('settings-display', 'ディスプレイ', 'desktop_windows', 'display'),
  settings('settings-sound', 'サウンド', 'volume_up', 'sound'),
  settings('settings-notifications', '通知', 'notifications', 'notifications'),
  settings('settings-power', '電源', 'bolt', 'powersleep'),
  settings('settings-bluetooth', 'Bluetooth', 'bluetooth', 'bluetooth'),
  settings('settings-wifi', 'Wi-Fi', 'wifi', 'network-wifi'),
  settings('settings-network', 'ネットワーク', 'lan', 'network-status'),
  settings('settings-personalize', '背景', 'palette', 'personalization-background'),
  settings('settings-apps', 'アプリ', 'apps', 'appsfeatures'),
  settings('settings-default-apps', '既定のアプリ', 'checklist', 'defaultapps'),
  settings('settings-update', 'Windows Update', 'update', 'windowsupdate'),
  settings('settings-storage', 'ストレージ', 'hard_drive', 'storagesense'),
  settings('settings-mouse', 'マウス', 'mouse', 'mousetouchpad'),
  settings('settings-language', '言語', 'translate', 'regionlanguage'),
  settings('settings-time', '日付と時刻', 'schedule', 'dateandtime'),
  settings('settings-printers', 'プリンター', 'print', 'printers'),
  settings('settings-about', 'バージョン情報', 'info', 'about'),

  admin('control', 'コントロールパネル', 'tune', exec('control.exe'), [`${SYS32}control.exe`]),
  admin('devmgmt', 'デバイスマネージャー', 'device_hub', exec('mmc.exe', ['devmgmt.msc']), [`${SYS32}devmgmt.msc`]),
  admin('taskmgr', 'タスクマネージャー', 'monitoring', exec('taskmgr.exe'), [`${SYS32}Taskmgr.exe`], { shortcut: 'Ctrl + Shift + Esc' }),
  admin('services', 'サービス', 'settings_applications', exec('mmc.exe', ['services.msc']), [`${SYS32}services.msc`]),
  admin('diskmgmt', 'ディスクの管理', 'storage', exec('mmc.exe', ['diskmgmt.msc']), [`${SYS32}diskmgmt.msc`]),
  admin('eventvwr', 'イベントビューアー', 'event_note', exec('mmc.exe', ['eventvwr.msc']), [`${SYS32}eventvwr.msc`]),
  admin('sysdm', 'システムのプロパティ', 'computer', exec('control.exe', ['sysdm.cpl']), [`${SYS32}sysdm.cpl`]),
  admin('ncpa', 'ネットワーク接続', 'lan', exec('control.exe', ['ncpa.cpl']), [`${SYS32}ncpa.cpl`]),
  admin('appwiz', 'プログラムと機能', 'apps', exec('control.exe', ['appwiz.cpl']), [`${SYS32}appwiz.cpl`]),
  admin('regedit', 'レジストリエディター', 'key', exec('regedit.exe'), ['C:\\Windows\\regedit.exe']),
  admin('cmd', 'コマンドプロンプト', 'terminal', exec('cmd.exe'), [`${SYS32}cmd.exe`]),
  admin('powershell', 'PowerShell', 'terminal', exec('powershell.exe'), [`${SYS32}WindowsPowerShell\\v1.0\\powershell.exe`]),
  admin('terminal', 'ターミナル', 'terminal', exec('wt.exe'), [store('Microsoft.WindowsTerminal_8wekyb3d8bbwe!App')]),

  folder('explorer', 'エクスプローラー', 'folder_open', null, { shortcut: 'Win + E' }),
  folder('this-pc', 'PC', 'computer', 'shell:MyComputerFolder'),
  folder('downloads', 'ダウンロード', 'download', 'shell:Downloads', { folder: 'downloads' }),
  folder('documents', 'ドキュメント', 'description', 'shell:Personal', { folder: 'documents' }),
  folder('desktop', 'デスクトップ', 'desktop_windows', 'shell:Desktop', { folder: 'desktop' }),
  folder('pictures', 'ピクチャ', 'image', 'shell:My Pictures', { folder: 'pictures' }),
  folder('music', 'ミュージック', 'music_note', 'shell:My Music', { folder: 'music' }),
  folder('videos', 'ビデオ', 'movie', 'shell:My Video', { folder: 'videos' }),
  folder('recycle-bin', 'ごみ箱', 'delete', 'shell:RecycleBinFolder'),
  folder('startup', 'スタートアップ', 'rocket_launch', 'shell:Startup'),

  tool('calc', '電卓', 'calculate', exec('calc.exe'), [store(CALC), `${SYS32}calc.exe`], {
    dock: { aumids: [CALC], exes: ['calculatorapp.exe', 'calc.exe'] },
  }),
  tool('notepad', 'メモ帳', 'edit_note', exec('notepad.exe'), [store(NOTEPAD), `${SYS32}notepad.exe`], {
    dock: { aumids: [NOTEPAD], exes: ['notepad.exe'] },
  }),
  tool('paint', 'ペイント', 'brush', exec('mspaint.exe'), [store(PAINT), `${SYS32}mspaint.exe`], {
    dock: { aumids: [PAINT], exes: ['mspaint.exe'] },
  }),
  // ストア版の付箋。OneNote に入っている新しい版は「アプリ」の一覧から登録する
  tool('sticky-notes', '付箋', 'sticky_note_2', exec('explorer.exe', [store(STICKY)]), [store(STICKY)], {
    dock: { aumids: [STICKY], exes: ['microsoft.notes.exe'] },
  }),
  tool('snip', '画面の切り取り', 'content_cut', uri('ms-screenclip:'), [store('Microsoft.ScreenSketch_8wekyb3d8bbwe!App'), `${SYS32}SnippingTool.exe`], {
    shortcut: 'Win + Shift + S',
  }),

  {
    id: 'lock',
    label: '画面のロック',
    category: '操作',
    command: exec('rundll32.exe', ['user32.dll,LockWorkStation']),
    symbol: 'lock',
    kind: 'SYS',
    // ロックには専用のアイコンを持つファイルがないので、記号で表示する
    iconSources: [],
    shortcut: 'Win + L',
  },
];

const byId = new Map(PRESETS.map((p) => [p.id, p]));

export function findPreset(id: string): Preset | undefined {
  return byId.get(id);
}
