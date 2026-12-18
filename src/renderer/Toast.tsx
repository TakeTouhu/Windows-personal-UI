import { useEffect } from 'preact/hooks';

interface Props {
  messages: string[];
  onDone(): void;
}

/** 短いメッセージ。新しいメッセージが来るたびに 4 秒数え直して消える。 */
export function Toast({ messages, onDone }: Props) {
  useEffect(() => {
    if (messages.length === 0) return;
    const t = setTimeout(onDone, 4000);
    return () => clearTimeout(t);
  }, [messages]);
  if (messages.length === 0) return null;
  return (
    <div class="toast" data-testid="toast" role="status">
      {messages.map((m, i) => (
        <div key={i}>{m}</div>
      ))}
    </div>
  );
}
