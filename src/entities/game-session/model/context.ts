import { createContext } from "react";
import type { AsyncResult } from "@/shared/lib/result";
import type { Side } from "@/entities/game-session/api/rust-types";
import type {
  GameSessionView,
  GameStartRequest,
  StartRefusal,
} from "@/entities/game-session/model/types";

/**
 * 対局の状態と操作。操作の `Err` は、Rust が拒否した理由の文、または対局がないことを示す文である
 */
export type GameSessionContextValue = {
  view: GameSessionView;
  /**
   * 対局を開始する。開始を拒否する理由がある場合は、`view` を変更しないで、理由を返す。他の場合は、
   * エンジンの起動が完了した後に `null` を返す。起動に失敗した場合も `null` を返して、`view` を
   * `failed` にする
   */
  start: (request: GameStartRequest) => Promise<StartRefusal | null>;
  /** 対局を開始できない理由を返す。開始できる場合は `null` を返す。`view` は変更しない */
  startRefusal: () => Promise<StartRefusal | null>;
  /** 人の指し手を送る。`Ok` は、Rust が指し手を採用したことを示す */
  submitMove: (side: Side, usiMove: string) => AsyncResult<void>;
  /** 人の対局者の投了を送る。エンジンの側の投了は `Err` になる */
  resign: (side: Side) => AsyncResult<void>;
  /** 勝敗なしで対局を中断する */
  abort: () => AsyncResult<void>;
  /**
   * 対局を終了して、`view` を `idle` にする。エンジンの使用を終了できなかった場合は `Err` を
   * 返して、`view` に対局を残す。もう一度呼び出せる。
   *
   * 対局の開始を待っている間に呼び出した場合は、開始が完了した時点で、その対局を終了する。
   */
  closeSession: () => AsyncResult<void>;
};

export const GameSessionContext = createContext<GameSessionContextValue | null>(null);
