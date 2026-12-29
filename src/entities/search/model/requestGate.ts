import type { RequestId } from "@/entities/search/api/ids";

/**
 * 結果を受け取る検索の番号の範囲。
 *
 * - `see`: 使用されている番号を記録する。`closeAll` が閉じる範囲は、記録した最大の番号までである
 * - `accepts`: 結果を受け取る番号かどうかを返す。記録していない番号も受け取る
 * - `close`: 1つの検索の結果を、受け取らないようにする
 * - `closeAll`: 現在までの全部の検索の結果を、受け取らないようにする
 * - `openedAt`: 最後の `closeAll` を表す値を返す。値が変わった場合は、その間に `closeAll` を呼び出している
 */
export type RequestGate = {
  see: (requestId: RequestId) => void;
  accepts: (requestId: RequestId) => boolean;
  close: (requestId: RequestId) => void;
  closeAll: () => void;
  openedAt: () => number;
};

export function createRequestGate(): RequestGate {
  const closed = new Set<RequestId>();
  let firstOpen: RequestId = 1;
  let maxSeen: RequestId = 0;
  let closings = 0;

  return {
    see: (requestId) => {
      maxSeen = Math.max(maxSeen, requestId);
    },
    accepts: (requestId) => requestId >= firstOpen && !closed.has(requestId),
    close: (requestId) => {
      closed.add(requestId);
    },
    closeAll: () => {
      firstOpen = maxSeen + 1;
      closed.clear();
      closings += 1;
    },
    openedAt: () => closings,
  };
}
