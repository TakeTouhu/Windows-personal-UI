import { useEffect } from 'preact/hooks';

interface Props {
  messages: string[];
  /** false の間（パネルが隠れている間）は数えない */
  active: boolean;
  onDone(): void;
}

/**
 * 短いメッセージ。新しいメッセージが来るたびに 4 秒数え直して消える。
 * パネルが隠れている間は数えない（ログイン時に隠れたまま起動したときのお知らせを、最初に開いたときに見せる）。
 */
export function Toast({ messages, active, onDone }: Props) {
  useEffect(() => {
    if (messages.length === 0 || !active) return;
    const t = setTimeout(onDone, 4000);
    return () => clearTimeout(t);
  }, [messages, active]);
  if (messages.length === 0) return null;
  return (
    <div class="toast" data-testid="toast" role="status">
      {messages.map((m, i) => (
        <div key={i}>{m}</div>
      ))}
    </div>
  );
}
