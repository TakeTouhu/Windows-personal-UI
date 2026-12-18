import { useState } from 'preact/hooks';
import { PANEL_MAX, PANEL_MIN, type Config, type Settings } from '../shared/types';
import { HotkeyInput, isHotkeyTaken } from './HotkeyInput';

interface Props {
  config: Config;
  /** 設定を変えてすぐ保存する */
  onChange(patch: Partial<Settings>): void;
  onExport(): void;
  onImport(): void;
  onClose(): void;
}

/** 設定。変更はその場で保存する。 */
export function SettingsDialog({ config, onChange, onExport, onImport, onClose }: Props) {
  const { settings } = config;
  // スライダーを動かしている間は表示だけ変え、離したときに保存する
  const [sizeDraft, setSizeDraft] = useState<number | null>(null);
  // ほかと重なるホットキーは保存せず、ここにだけ残して知らせる
  const [hotkeyDraft, setHotkeyDraft] = useState<string | null>(null);
  const taken = config.tiles.flatMap((t) => (t.hotkey ? [t.hotkey] : []));

  const changeHotkey = (v: string | null) => {
    if (!v) return;
    if (isHotkeyTaken(v, taken)) {
      setHotkeyDraft(v);
      return;
    }
    setHotkeyDraft(null);
    if (v !== settings.panelHotkey) onChange({ panelHotkey: v });
  };

  const size = sizeDraft ?? settings.panelSize;
  const checkbox = (key: 'hideOnBlur' | 'hideAfterLaunch' | 'launchAtLogin', testId: string, text: string) => (
    <label class="check">
      <input type="checkbox" data-testid={testId} checked={settings[key]} onChange={(e) => onChange({ [key]: e.currentTarget.checked })} />
      {text}
    </label>
  );

  return (
    <div class="dialog-backdrop">
      <div class="dialog" data-testid="settings-dialog" role="dialog" aria-modal="true" aria-label="設定">
        <div class="dialog-title">設定</div>
        <div class="dialog-body">
          <div class="field">
            <span>パネルを呼び出すホットキー</span>
            <HotkeyInput value={hotkeyDraft ?? settings.panelHotkey} onChange={changeHotkey} taken={taken} testId="settings-hotkey" allowClear={false} />
          </div>
          <div class="field">
            <span>パネルの大きさ</span>
            <div class="size-row">
              <input
                type="range"
                data-testid="settings-size"
                min={PANEL_MIN}
                max={PANEL_MAX}
                step={20}
                value={size}
                onInput={(e) => setSizeDraft(Number(e.currentTarget.value))}
                onChange={(e) => {
                  const v = Number(e.currentTarget.value);
                  setSizeDraft(null);
                  if (v !== settings.panelSize) onChange({ panelSize: v });
                }}
              />
              <span class="size-value" data-testid="settings-size-value">
                {size}px
              </span>
            </div>
            <div class="field-note">画面より大きい場合は、画面に収まる大きさで表示します</div>
          </div>
          <div class="field">
            <span>動作</span>
            {checkbox('hideOnBlur', 'settings-hide-on-blur', 'パネルの外をクリックしたら隠す')}
            {checkbox('hideAfterLaunch', 'settings-hide-after-launch', '起動したらパネルを隠す')}
            {checkbox('launchAtLogin', 'settings-login', 'Windows にサインインしたら自動で起動する')}
          </div>
          <div class="field">
            <span>配置の書き出し・読み込み</span>
            <div class="button-row">
              <button type="button" data-testid="settings-export" onClick={onExport}>
                書き出す…
              </button>
              <button type="button" data-testid="settings-import" onClick={onImport}>
                読み込む…
              </button>
            </div>
            <div class="field-note">読み込むと、今の配置と設定はファイルの内容に置き換わります</div>
          </div>
        </div>
        <div class="dialog-actions">
          <button type="button" class="primary" data-testid="settings-close" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
