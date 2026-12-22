import { describe, expect, it } from 'vitest';
import { MIN_SHOW_MS, pushStatus, tickStatus, type StatusState } from '../../src/renderer/statusQueue';

const empty: StatusState = { current: null, queue: [], shownAt: null };
const m = (text: string, error = false) => ({ text, error });

describe('下の帯のメッセージの順番', () => {
  it('2 件を同時に入れると 1 件目が出て、見えている間に 4000ms 経つと 2 件目、2 件目はその後も残る', () => {
    let s = pushStatus(empty, [m('a'), m('b')], 0, true);
    expect(s.current).toEqual(m('a'));
    s = tickStatus(s, MIN_SHOW_MS - 1, true);
    expect(s.current).toEqual(m('a'));
    s = tickStatus(s, MIN_SHOW_MS, true);
    expect(s.current).toEqual(m('b'));
    s = tickStatus(s, 60_000, true);
    expect(s.current).toEqual(m('b'));
    expect(s.queue).toEqual([]);
  });

  it('見えていない間は時間が進まない', () => {
    let s = pushStatus(empty, [m('a'), m('b')], 0, false);
    expect(s.current).toEqual(m('a'));
    s = tickStatus(s, 100_000, false);
    expect(s.current).toEqual(m('a'));
    s = tickStatus(s, 100_000, true); // ここから数え始める
    s = tickStatus(s, 100_000 + MIN_SHOW_MS - 1, true);
    expect(s.current).toEqual(m('a'));
    s = tickStatus(s, 100_000 + MIN_SHOW_MS, true);
    expect(s.current).toEqual(m('b'));
  });

  it('途中で隠れたら、もう一度見えてから数え直す', () => {
    let s = pushStatus(empty, [m('a'), m('b')], 0, true);
    s = tickStatus(s, 3000, false);
    s = tickStatus(s, 50_000, true);
    s = tickStatus(s, 50_000 + MIN_SHOW_MS - 1, true);
    expect(s.current).toEqual(m('a'));
  });

  it('新しいメッセージは表示中のものを 4000ms 経つまで押しのけない', () => {
    let s = pushStatus(empty, [m('a')], 0, true);
    s = pushStatus(s, [m('b', true)], 1000, true);
    expect(s.current).toEqual(m('a'));
    s = tickStatus(s, MIN_SHOW_MS, true);
    expect(s.current).toEqual(m('b', true));
  });

  it('表示中のものが 4000ms 以上出ていれば、新しいメッセージはすぐに出る', () => {
    let s = pushStatus(empty, [m('a')], 0, true);
    s = tickStatus(s, 10_000, true);
    s = pushStatus(s, [m('b')], 10_000, true);
    expect(s.current).toEqual(m('b'));
    expect(s.shownAt).toBe(10_000);
  });

  it('変わらないときは同じオブジェクトを返す（再描画の無限ループを防ぐ）', () => {
    const s = pushStatus(empty, [m('a')], 0, true);
    expect(tickStatus(s, 1, true)).toBe(s);
    expect(tickStatus(empty, 1, true)).toBe(empty);
  });
});
