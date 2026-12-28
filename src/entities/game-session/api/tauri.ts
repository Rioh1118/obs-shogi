import { invoke } from "@tauri-apps/api/core";
import type {
  GameId,
  GameSettings,
  GameSnapshot,
  Side,
} from "@/entities/game-session/api/rust-types";

/**
 * 対局を開始して、対局の ID を返す。エンジンの起動が完了するまで待つ。
 *
 * 開始できなかった場合は、理由の文で reject する。最初の `turnChanged` は、この関数が値を返す前に
 * 届く。先に `listenToGameEvents` でリッスンする。最初の探索の失敗は、`reason` が
 * `engineFailure` の `over` のイベントで届く。
 */
export async function startGame(settings: GameSettings): Promise<GameId> {
  return await invoke("start_game", { settings });
}

/** 終局した対局の操作を拒否する場合に、Rust が返す文。終局の結果は `over` のイベントで届く */
export const ALREADY_OVER = "game is already over";

/**
 * 人の指し手を送る。合法手かどうかは検査しない。Rust が指し手を採用した場合に resolve して、
 * 採用しなかった場合は理由の文で reject する
 */
export async function submitGameMove(gameId: GameId, side: Side, usiMove: string): Promise<void> {
  return await invoke("submit_game_move", { gameId, side, usiMove });
}

/**
 * `moveDecided` の指し手を認めて、対局を続行する。`moves` は、棋譜の開始局面からの全部の指し手で、
 * `initialMoves` と決定した指し手を含む。
 *
 * Rust が保持している指し手と一致しない場合と、対局が終局している場合（`ALREADY_OVER`）は
 * reject する。同じ値で再試行しても成功しない。手数が Rust の上限を超えた場合は、reject しないで、
 * `reason` が `rule` の `over` のイベントを発行する。
 */
export async function continueGame(gameId: GameId, moves: string[]): Promise<void> {
  return await invoke("continue_game", { gameId, moves });
}

/**
 * `moveDecided` の指し手で対局を終局にする。`winner` の `null` は、勝敗がないことを示す。
 * `detail` は、`over` のイベントの結果に含まれる。長い文は末尾が削除されて、制御文字は別の文字に
 * 置き換わる。
 *
 * 対局が終局している場合は `ALREADY_OVER` で reject する。
 */
export async function endGameByRule(
  gameId: GameId,
  winner: Side | null,
  detail: string | null,
): Promise<void> {
  return await invoke("end_game_by_rule", { gameId, winner, detail });
}

/**
 * 人の対局者の投了を送る。`side` がエンジンの場合と、対局が終局している場合は reject する。終局の
 * 理由は、`over` のイベントの結果で判定する
 */
export async function resignGame(gameId: GameId, side: Side): Promise<void> {
  return await invoke("resign_game", { gameId, side });
}

/**
 * 勝敗なしで対局を中断する。対局が終局している場合は `ALREADY_OVER` で reject する。終局の理由は、
 * `over` のイベントの結果で判定する
 */
export async function abortGame(gameId: GameId): Promise<void> {
  return await invoke("abort_game", { gameId });
}

/**
 * 対局を終了して、エンジンの使用を終了する。対局中の場合は、先に対局を中断する。終局しただけでは、
 * エンジンは終了しない。
 *
 * 他の操作を処理している間は `the game is busy` で開始する文で reject する。この場合はエンジンが
 * 残るので、もう一度呼び出す。`unknown game` で開始する文の reject は、対局がないことを示す。
 */
export async function closeGame(gameId: GameId): Promise<void> {
  return await invoke("close_game", { gameId });
}

/** 対局の現在の状態を返す。対局がない場合と、終了の途中の場合は reject する */
export async function getGameState(gameId: GameId): Promise<GameSnapshot> {
  return await invoke("get_game_state", { gameId });
}

/** Rust が保持している全部の対局の ID を返す。終局した対局と、終了の途中の対局を含む */
export async function listGames(): Promise<GameId[]> {
  return await invoke("list_games");
}
