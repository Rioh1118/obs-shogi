import { useCallback, useEffect, useRef } from "react";

const stack: object[] = [];

function pushOverlay(token: object): void {
  stack.push(token);
}

function popOverlay(token: object): void {
  const at = stack.indexOf(token);
  if (at >= 0) stack.splice(at, 1);
}

/** `useOverlayLayer` に真を渡しているコンポーネントが、1つ以上あるかどうかを返す。 */
export function hasOpenOverlay(): boolean {
  return stack.length > 0;
}

/**
 * `open` が真の間、前面に表示する要素（モーダル、付箋、メニュー）として登録する。
 *
 * 最後に登録した要素であるかどうかを返す関数を返す。この関数が真を返す場合だけ、Escape とフォーカスを処理する。
 */
export function useOverlayLayer(open: boolean): () => boolean {
  const tokenRef = useRef<object>({});

  useEffect(() => {
    if (!open) return;
    const token = tokenRef.current;
    pushOverlay(token);
    return () => popOverlay(token);
  }, [open]);

  return useCallback(() => stack[stack.length - 1] === tokenRef.current, []);
}
