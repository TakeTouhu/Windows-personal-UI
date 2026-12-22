/**
 * 下の帯のメッセージの順番と表示時間（純粋）。
 * 1 件ずつ出し、パネルが見えている間に MIN_SHOW_MS 経ったら次へ進む。最後の 1 件は次のメッセージまで残す。
 * 見えていない間は時間を数えず、途中で隠れたら、もう一度見えてから数え直す。
 */
export interface StatusMsg {
  text: string;
  error: boolean;
}

export interface StatusState {
  current: StatusMsg | null;
  queue: StatusMsg[];
  /** current を見えている状態で出し始めた時刻。見えていない間は null */
  shownAt: number | null;
}

export const MIN_SHOW_MS = 4000;

export const EMPTY_STATUS: StatusState = { current: null, queue: [], shownAt: null };

export function tickStatus(s: StatusState, now: number, visible: boolean): StatusState {
  if (!s.current) {
    if (s.queue.length === 0) return s;
    const [next, ...rest] = s.queue;
    return { current: next, queue: rest, shownAt: visible ? now : null };
  }
  if (!visible) return s.shownAt === null ? s : { ...s, shownAt: null };
  if (s.shownAt === null) return { ...s, shownAt: now };
  if (s.queue.length > 0 && now - s.shownAt >= MIN_SHOW_MS) {
    const [next, ...rest] = s.queue;
    return { current: next, queue: rest, shownAt: now };
  }
  return s;
}

export function pushStatus(s: StatusState, msgs: StatusMsg[], now: number, visible: boolean): StatusState {
  if (msgs.length === 0) return s;
  return tickStatus({ ...s, queue: [...s.queue, ...msgs] }, now, visible);
}
