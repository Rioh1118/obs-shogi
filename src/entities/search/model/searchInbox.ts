import type { Dispatch } from "react";

import type { RequestId } from "@/entities/search/api/ids";
import type { SearchEventHandlers } from "@/entities/search/api/tauri";
import { createHitBuffer } from "@/entities/search/model/hitBuffer";
import type { Action } from "@/entities/search/model/reducer";
import { createRequestGate } from "@/entities/search/model/requestGate";

/**
 * 索引と検索のイベントを `Action` に変換して、破棄した検索の結果を除く。
 *
 * - `handlers`: イベントを受け取る関数。`stop` の後は、ヒットと検索の開始を破棄する
 * - `expectRequest`: 検索を開始する前に呼び出す。戻り値の関数に番号を渡すと、検索を登録して `true` を返す。
 *   番号を待っている間に `dropAll` を呼び出した場合は、登録しないで `false` を返す
 * - `drop`: 1つの検索の結果を破棄する。その後に届いた結果も破棄する
 * - `dropAll`: 現在までの全部の検索の結果を破棄して、索引を開く状態にする
 */
export type SearchInbox = {
  handlers: SearchEventHandlers;
  expectRequest: () => (requestId: RequestId) => boolean;
  drop: (requestId: RequestId) => void;
  dropAll: () => void;
  start: () => void;
  stop: () => void;
};

export function createSearchInbox(dispatch: Dispatch<Action>): SearchInbox {
  const gate = createRequestGate();
  const buffer = createHitBuffer((payload) => dispatch({ type: "search_hits", payload }));
  let isStarted = true;

  const accepts = (requestId: RequestId) => {
    gate.see(requestId);
    return isStarted && gate.accepts(requestId);
  };

  const drop = (requestId: RequestId) => {
    gate.close(requestId);
    buffer.discard(requestId);
    dispatch({ type: "clear_search", payload: { requestId } });
  };

  return {
    handlers: {
      onIndexState: (payload) => dispatch({ type: "index_state", payload }),
      onIndexProgress: (payload) => dispatch({ type: "index_progress", payload }),
      onIndexWarn: (payload) => dispatch({ type: "index_warn", payload }),

      onSearchBegin: (payload) => {
        if (accepts(payload.requestId)) dispatch({ type: "search_begin", payload });
      },
      onSearchChunk: (payload) => {
        if (accepts(payload.requestId)) buffer.add(payload);
      },
      onSearchEnd: (payload) => {
        buffer.flush();
        dispatch({ type: "search_end", payload });
      },
      onSearchError: (payload) => {
        buffer.flush();
        dispatch({ type: "search_error", payload });
      },
    },

    expectRequest: () => {
      const openedAt = gate.openedAt();
      return (requestId) => {
        gate.see(requestId);
        if (gate.openedAt() !== openedAt) {
          drop(requestId);
          return false;
        }
        dispatch({ type: "search_requested", payload: { requestId } });
        return true;
      };
    },

    drop,

    dropAll: () => {
      gate.closeAll();
      buffer.discard();
      dispatch({ type: "open_start" });
    },

    start: () => {
      isStarted = true;
    },
    stop: () => {
      isStarted = false;
      buffer.discard();
    },
  };
}
