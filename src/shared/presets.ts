export type Command = { type: 'uri'; uri: string } | { type: 'exec'; file: string; args: string[] };

export type PresetCategory = '設定' | '管理ツール' | 'フォルダ' | 'ツール' | '操作';

export interface Preset {
  id: string;
  label: string;
  glyph: string;
  category: PresetCategory;
  command: Command;
}

const uri = (u: string): Command => ({ type: 'uri', uri: u });
const exec = (file: string, args: string[] = []): Command => ({ type: 'exec', file, args });

function settings(id: string, label: string, glyph: string, page: string): Preset {
  return { id, label, glyph, category: '設定', command: uri(`ms-settings:${page}`) };
}
function admin(id: string, label: string, glyph: string, command: Command): Preset {
  return { id, label, glyph, category: '管理ツール', command };
}
function folder(id: string, label: string, glyph: string, args: string[]): Preset {
  return { id, label, glyph, category: 'フォルダ', command: exec('explorer.exe', args) };
}

/** Windows の機能のプリセット。誤クリックで危険な操作（シャットダウン等）は入れない。 */
export const PRESETS: Preset[] = [
  settings('settings-home', '設定', '⚙️', ''),
  settings('settings-display', 'ディスプレイ', '🖥️', 'display'),
  settings('settings-sound', 'サウンド', '🔊', 'sound'),
  settings('settings-notifications', '通知', '🔔', 'notifications'),
  settings('settings-power', '電源', '🔋', 'powersleep'),
  settings('settings-bluetooth', 'Bluetooth', '📶', 'bluetooth'),
  settings('settings-wifi', 'Wi-Fi', '📡', 'network-wifi'),
  settings('settings-network', 'ネットワーク', '🌐', 'network-status'),
  settings('settings-personalize', '背景', '🎨', 'personalization-background'),
  settings('settings-apps', 'アプリ', '📦', 'appsfeatures'),
  settings('settings-default-apps', '既定のアプリ', '✅', 'defaultapps'),
  settings('settings-update', 'Windows Update', '🔄', 'windowsupdate'),
  settings('settings-storage', 'ストレージ', '💽', 'storagesense'),
  settings('settings-mouse', 'マウス', '🖱️', 'mousetouchpad'),
  settings('settings-language', '言語', '🈁', 'regionlanguage'),
  settings('settings-time', '日付と時刻', '🕒', 'dateandtime'),
  settings('settings-printers', 'プリンター', '🖨️', 'printers'),
  settings('settings-about', 'バージョン情報', 'ℹ️', 'about'),

  admin('control', 'コントロールパネル', '🧰', exec('control.exe')),
  admin('devmgmt', 'デバイスマネージャー', '🔌', exec('mmc.exe', ['devmgmt.msc'])),
  admin('taskmgr', 'タスクマネージャー', '📊', exec('taskmgr.exe')),
  admin('services', 'サービス', '⚙️', exec('mmc.exe', ['services.msc'])),
  admin('diskmgmt', 'ディスクの管理', '💾', exec('mmc.exe', ['diskmgmt.msc'])),
  admin('eventvwr', 'イベントビューアー', '📜', exec('mmc.exe', ['eventvwr.msc'])),
  admin('sysdm', 'システムのプロパティ', '🖥️', exec('control.exe', ['sysdm.cpl'])),
  admin('ncpa', 'ネットワーク接続', '🔗', exec('control.exe', ['ncpa.cpl'])),
  admin('appwiz', 'プログラムと機能', '🗂️', exec('control.exe', ['appwiz.cpl'])),
  admin('regedit', 'レジストリエディター', '🗝️', exec('regedit.exe')),
  admin('cmd', 'コマンドプロンプト', '⌨️', exec('cmd.exe')),
  admin('powershell', 'PowerShell', '🐚', exec('powershell.exe')),
  admin('terminal', 'ターミナル', '🪟', exec('wt.exe')),

  folder('explorer', 'エクスプローラー', '📁', []),
  folder('this-pc', 'PC', '💻', ['shell:MyComputerFolder']),
  folder('downloads', 'ダウンロード', '⬇️', ['shell:Downloads']),
  folder('documents', 'ドキュメント', '📄', ['shell:Personal']),
  folder('desktop', 'デスクトップ', '🖼️', ['shell:Desktop']),
  folder('pictures', 'ピクチャ', '🏞️', ['shell:My Pictures']),
  folder('music', 'ミュージック', '🎵', ['shell:My Music']),
  folder('videos', 'ビデオ', '🎬', ['shell:My Video']),
  folder('recycle-bin', 'ごみ箱', '🗑️', ['shell:RecycleBinFolder']),
  folder('startup', 'スタートアップ', '🚀', ['shell:Startup']),

  { id: 'calc', label: '電卓', glyph: '🧮', category: 'ツール', command: exec('calc.exe') },
  { id: 'notepad', label: 'メモ帳', glyph: '📝', category: 'ツール', command: exec('notepad.exe') },
  { id: 'paint', label: 'ペイント', glyph: '🖌️', category: 'ツール', command: exec('mspaint.exe') },
  { id: 'snip', label: '画面の切り取り', glyph: '✂️', category: 'ツール', command: uri('ms-screenclip:') },

  { id: 'lock', label: '画面のロック', glyph: '🔒', category: '操作', command: exec('rundll32.exe', ['user32.dll,LockWorkStation']) },
];

const byId = new Map(PRESETS.map((p) => [p.id, p]));

export function findPreset(id: string): Preset | undefined {
  return byId.get(id);
}
