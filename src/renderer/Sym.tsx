/** Material Symbols の記号（同梱のフォントのリガチャで、名前が記号になる） */
export function Sym({ name, size, class: cls }: { name: string; size?: number; class?: string }) {
  return (
    <span class={cls ? `sym ${cls}` : 'sym'} aria-hidden="true" style={size ? { fontSize: `${size}px` } : undefined}>
      {name}
    </span>
  );
}
