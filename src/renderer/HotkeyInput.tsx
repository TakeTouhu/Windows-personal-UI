import { useEffect, useRef } from 'preact/hooks';
import { acceleratorFromKeyEvent, formatAccelerator, sameAccelerator } from '../shared/accelerator';
import { api } from './api';

export const HOTKEY_TAKEN = 'ほかで使用中のホットキーです';

/** value が taken のどれかと同じキーの組み合わせか */
export function isHotkeyTaken(value: string | null, taken: string[]): boolean {
  return !!value && taken.some((t) => sameAccelerator(t, value));
}

interface Props {
  value: string | null;
  onChange(v: string | null): void;
  /** 重複とみなすアクセラレータ */
  taken: string[];
  testId?: string;
  /** false なら消せない（パネル用ホットキーなど、必ず必要なもの） */
  allowClear?: boolean;
}

/** ホットキーの記録欄。選んでいる間は本体のホットキーを止め、押したキーをそのまま記録する。 */
export function HotkeyInput({ value, onChange, taken, testId, allowClear = true }: Props) {
  const suspended = useRef(false);
  const setSuspended = (s: boolean) => {
    if (suspended.current === s) return;
    suspended.current = s;
    api.suspendHotkeys(s);
  };
  // 記録中にダイアログが閉じても、ホットキーを止めたままにしない
  useEffect(() => () => setSuspended(false), []);

  const onKeyDown = (e: KeyboardEvent) => {
    const plain = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) return; // フォーカス移動はそのまま
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') {
      (e.currentTarget as HTMLInputElement).blur();
      return;
    }
    if (plain && (e.key === 'Backspace' || e.key === 'Delete')) {
      if (allowClear) onChange(null);
      return;
    }
    const acc = acceleratorFromKeyEvent(e);
    if (acc) onChange(acc);
  };

  const taken_ = isHotkeyTaken(value, taken);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (taken_) errorRef.current?.scrollIntoView({ block: 'nearest' });
  }, [taken_]);
  return (
    <div class="hotkey">
      <div class="hotkey-row">
        <input
          type="text"
          readOnly
          data-testid={testId ?? 'hotkey-input'}
          value={value ? formatAccelerator(value) : ''}
          placeholder="ここを選んでキーを押す"
          aria-invalid={taken_}
          onKeyDown={onKeyDown}
          onFocus={() => setSuspended(true)}
          onBlur={() => setSuspended(false)}
        />
        {allowClear && (
          <button type="button" data-testid="hotkey-clear" title="ホットキーを消す" disabled={!value} onClick={() => onChange(null)}>
            消す
          </button>
        )}
      </div>
      {taken_ && (
        <div class="field-error" data-testid="hotkey-error" role="alert" ref={errorRef}>
          {HOTKEY_TAKEN}
        </div>
      )}
    </div>
  );
}
