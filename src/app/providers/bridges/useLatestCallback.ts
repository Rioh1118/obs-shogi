import { useCallback, useEffect, useRef } from "react";

/**
 * 最後のレンダリングの `callback` を呼び出す関数を返す。戻り値は変わらない。
 *
 * 通知の操作のように、レンダリングの後の時点で呼び出す関数に使用する。レンダリングの途中では呼び出さない。
 */
export function useLatestCallback<Args extends unknown[], Result>(
  callback: (...args: Args) => Result,
): (...args: Args) => Result {
  const latestRef = useRef(callback);
  useEffect(() => {
    latestRef.current = callback;
  }, [callback]);

  return useCallback((...args: Args) => latestRef.current(...args), []);
}
