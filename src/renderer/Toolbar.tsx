interface Props {
  hasSelection: boolean;
  onDone(): void;
  onMatch(): void;
  onDelete(): void;
  onSettings(): void;
}

export function Toolbar({ hasSelection, onDone, onMatch, onDelete, onSettings }: Props) {
  return (
    <div class="toolbar" data-testid="toolbar">
      <button type="button" data-testid="toolbar-done" onClick={onDone}>
        完了
      </button>
      <button type="button" data-testid="toolbar-match" disabled={!hasSelection} onClick={onMatch} title="選んだグリッドを、別のグリッドと同じ大きさにする">
        サイズを合わせる
      </button>
      <button type="button" data-testid="toolbar-delete" disabled={!hasSelection} onClick={onDelete}>
        削除
      </button>
      <button type="button" data-testid="toolbar-settings" onClick={onSettings}>
        設定
      </button>
    </div>
  );
}
