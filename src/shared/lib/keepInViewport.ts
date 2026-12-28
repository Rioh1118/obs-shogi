export type ViewportBox = { left: number; top: number };

/**
 * 表示する位置を、ウィンドウの端から `margin` px 以上内側になるように変更して返す。
 *
 * `size` がウィンドウより大きい場合は、左上を `margin` の位置にする。
 */
export function keepInViewport(
  at: { x: number; y: number },
  size: { width: number; height: number },
  margin = 8,
): ViewportBox {
  const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value));

  return {
    left: clamp(at.x, margin, Math.max(margin, window.innerWidth - size.width - margin)),
    top: clamp(at.y, margin, Math.max(margin, window.innerHeight - size.height - margin)),
  };
}
