interface Props {
  onDone(): void;
}

export function Toolbar({ onDone }: Props) {
  return (
    <div class="toolbar" data-testid="toolbar">
      <button type="button" data-testid="toolbar-done" onClick={onDone}>
        完了
      </button>
    </div>
  );
}
