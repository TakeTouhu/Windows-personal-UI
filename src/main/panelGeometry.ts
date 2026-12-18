export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * パネルの位置と大きさ。大きさは作業領域（タスクバーを除く画面）に収まるまで縮め、
 * center（省略時は作業領域の中央）を中心に置いて、はみ出す分は内側へ寄せる。
 */
export function panelBounds(size: number, workArea: Box, center?: { x: number; y: number }): Box {
  const s = Math.min(size, workArea.width, workArea.height);
  const c = center ?? { x: workArea.x + workArea.width / 2, y: workArea.y + workArea.height / 2 };
  const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
  return {
    x: clamp(Math.round(c.x - s / 2), workArea.x, workArea.x + workArea.width - s),
    y: clamp(Math.round(c.y - s / 2), workArea.y, workArea.y + workArea.height - s),
    width: s,
    height: s,
  };
}
