import type { GameSessionView } from "@/entities/game-session";
import type { useGameRecord } from "@/features/game-record";

type GameRecordView = ReturnType<typeof useGameRecord>["record"];

/**
 * 対局のビューに表示する段階。
 *
 * - `preparing`: 記録先の棋譜を作成しているか、対局の開始を待っている
 * - `notCreated`: 記録先の棋譜を作成できなかったので、対局を開始していない
 * - `notStarted`: 対局を開始できなかった。`undiscardedPath` は、作成した後に削除できなかった棋譜の絶対パスである
 */
export type PlayPhase =
  | { kind: "preparing" }
  | { kind: "notCreated"; reason: string }
  | { kind: "notStarted"; reason: string; undiscardedPath: string | null }
  | Extract<GameSessionView, { kind: "idle" | "live" | "over" }>;

/**
 * 対局の状態と記録の状態から、表示する段階を返す。
 *
 * 棋譜の作成は、対局の状態が変わる前に始まるので、記録の状態を先に判定する。
 */
export function playPhaseOf(view: GameSessionView, record: GameRecordView): PlayPhase {
  const createFailure = record?.createFailure ?? null;
  if (createFailure !== null) return { kind: "notCreated", reason: createFailure };
  if (record?.creating || view.kind === "starting") return { kind: "preparing" };
  if (view.kind !== "failed") return view;
  return {
    kind: "notStarted",
    reason: view.message,
    undiscardedPath: record?.undiscardedPath ?? null,
  };
}

/** 対局の画面がない間も、棋譜を開いていない画面に表示する段階かどうかを返す。 */
export function isNoticePhase({ kind }: PlayPhase): boolean {
  return kind === "preparing" || kind === "notCreated" || kind === "notStarted";
}
