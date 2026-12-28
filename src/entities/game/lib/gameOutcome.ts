import { createMoveByUSI, isValidSFEN, Record as OxRecord, RecordCursor } from "oxshogi";
import type { GameOutcome as OxGameOutcome, GameRules as OxGameRules } from "oxshogi";

import type { Side } from "@/entities/game-session";
import { Err, Ok, type Result } from "@/shared/lib/result";
import type { GameRules, JishogiRule } from "@/entities/game/lib/gameRules";
import { isPrefixOf, isUsiMove } from "@/entities/game/lib/usiMove";

/**
 * 裁定で決定する終局の種類。
 *
 * - `checkmate`: 手番の側に合法手がなく、王手が掛かっている
 * - `stalemate`: 手番の側に合法手がなく、王手が掛かっていない
 * - `repetitionDraw`: 千日手
 * - `perpetualCheck`: 連続王手の千日手。王手を続けた側が負けになる
 * - `tryRule`: 玉がトライルールの条件を満たした
 * - `maxMoves`: 手数が {@link GameRules} の `maxMoves` に達した
 *
 * 投了、時間切れ、中断は含まない。この3つは Rust が決定する。入玉宣言も含まない。
 */
export type GameOutcomeKind =
  "checkmate" | "stalemate" | "repetitionDraw" | "perpetualCheck" | "tryRule" | "maxMoves";

/** 裁定の結果。`winner` は `endGameByRule` に渡す値で、`null` は引き分けを表す */
export type GameOutcome = {
  kind: GameOutcomeKind;
  winner: Side | null;
};

/**
 * 裁定に使用する局面を作成できなかった原因。対局が継続中であることを表す `null` とは異なり、
 * `continueGame` を呼び出してはならない。
 *
 * - `unplayable_start_sfen`: 開始局面の SFEN を読み取れない
 * - `unplayable_move`: `ply` 手目の `usiMove` を読み取れないか、その局面で合法手ではない。`sfen`
 *   は、`usiMove` を指す直前の局面である
 *
 * どちらの対局者の反則であるかは、この型では表せない。
 *
 * TODO(#536): エンジンが反則の手を指した場合に、反則をした対局者が分かる終局にする。
 */
export type GameOutcomeFailure =
  | { code: "unplayable_start_sfen"; startSfen: string }
  | {
      code: "unplayable_move";
      usiMove: string;
      ply: number;
      sfen: string;
    };

/**
 * 裁定する対局の手順。`startSfen` は棋譜の開始局面で、`startpos` は使用できない。`usiMoves` は
 * 開始局面から現在の局面までの全部の指し手で、`continueGame` に渡す配列と同じである。途中の局面から
 * 開始した対局では、`GameSettings` の `initialMoves` を含む。
 */
export type GameProgress = {
  startSfen: string;
  usiMoves: readonly string[];
};

type OutcomeJudge = {
  judge(progress: GameProgress, rules: GameRules): Result<GameOutcome | null, GameOutcomeFailure>;
};

type HeldRecord = {
  startSfen: string;
  applied: string[];
  line: PlayedLine;
};

type PlayedLine = { record: OxRecord; cursor: RecordCursor };

function endsByTry(rule: JishogiRule): boolean {
  switch (rule) {
    case "try":
      return true;
    case "general24":
    case "general27":
    case "none":
      return false;
  }
}

const OXSHOGI_MAX_MOVES_LIMIT = 2 ** 32 - 1;

function oxshogiMaxMoves(maxMoves: number): number | undefined {
  if (!(maxMoves > 0)) return undefined;
  const limit = Math.ceil(maxMoves);
  return limit <= OXSHOGI_MAX_MOVES_LIMIT ? limit : undefined;
}

function oxshogiRulesOf(rules: GameRules): OxGameRules {
  return { tryRule: endsByTry(rules.jishogiRule), maxMoves: oxshogiMaxMoves(rules.maxMoves) };
}

function toGameOutcome(outcome: OxGameOutcome): GameOutcome {
  switch (outcome.type) {
    case "checkmate":
      return { kind: "checkmate", winner: outcome.winner };
    case "stalemate":
      return { kind: "stalemate", winner: outcome.winner };
    case "try":
      return { kind: "tryRule", winner: outcome.winner };
    case "perpetualCheck":
      return { kind: "perpetualCheck", winner: outcome.winner };
    case "repetitionDraw":
      return { kind: "repetitionDraw", winner: null };
    case "maxMoves":
      return { kind: "maxMoves", winner: null };
  }
}

function appendMoves(
  line: PlayedLine,
  usiMoves: readonly string[],
  basePly: number,
): Result<void, GameOutcomeFailure> {
  for (const [index, usiMove] of usiMoves.entries()) {
    const failure = { code: "unplayable_move", usiMove, ply: basePly + index + 1 } as const;
    const before = line.cursor.position;
    if (!isUsiMove(usiMove)) return Err({ ...failure, sfen: before });
    const move = createMoveByUSI(before, usiMove);
    if (!move) return Err({ ...failure, sfen: before });
    try {
      line.record = line.record.append(line.cursor, move);
    } catch {
      return Err({ ...failure, sfen: before });
    }
  }
  return Ok(undefined);
}

function buildRecord(progress: GameProgress): Result<PlayedLine, GameOutcomeFailure> {
  if (!isValidSFEN(progress.startSfen)) {
    return Err({ code: "unplayable_start_sfen", startSfen: progress.startSfen });
  }

  const record = new OxRecord(progress.startSfen);
  const line = { record, cursor: new RecordCursor(record) };
  const appended = appendMoves(line, progress.usiMoves, 0);
  return appended.success ? Ok(line) : appended;
}

function judgeRecord(line: PlayedLine, rules: GameRules): GameOutcome | null {
  const outcome = line.cursor.judgeGameOutcome(oxshogiRulesOf(rules));
  return outcome === undefined ? null : toGameOutcome(outcome);
}

/**
 * 現在の局面が終局であるかを判定する。対局が継続中の場合は `Ok(null)` を返し、局面を作成できない
 * 場合は `Err` を返す。
 *
 * 呼び出しのたびに、開始局面から全部の指し手を再生する。1手ごとに裁定する場合は {@link
 * createOutcomeJudge} を使用する。
 */
export function judgeGameOutcome(
  progress: GameProgress,
  rules: GameRules,
): Result<GameOutcome | null, GameOutcomeFailure> {
  const built = buildRecord(progress);
  return built.success ? Ok(judgeRecord(built.data, rules)) : built;
}

function isContinuation(held: HeldRecord, progress: GameProgress): boolean {
  return held.startSfen === progress.startSfen && isPrefixOf(held.applied, progress.usiMoves);
}

/**
 * 1手ごとの裁定に使用する判定器を作成する。`judge` の戻り値は {@link judgeGameOutcome} と
 * 同じである。
 *
 * 判定器は、前回までの指し手を再生した棋譜を保持する。`usiMoves` が前回の手順の続きの場合は、
 * 追加された指し手だけを再生する。開始局面か途中の指し手が前回と異なる場合は、全部の指し手を
 * 再生し直す。`Err` を返した場合は、保持している棋譜を破棄する。
 */
export function createOutcomeJudge(): OutcomeJudge {
  let held: HeldRecord | null = null;

  return {
    judge(progress, rules) {
      const reusable = held !== null && isContinuation(held, progress) ? held : null;

      if (reusable === null) {
        held = null;
        const built = buildRecord(progress);
        if (!built.success) return built;
        held = {
          startSfen: progress.startSfen,
          applied: [...progress.usiMoves],
          line: built.data,
        };
        return Ok(judgeRecord(held.line, rules));
      }

      const tail = progress.usiMoves.slice(reusable.applied.length);
      const appended = appendMoves(reusable.line, tail, reusable.applied.length);
      if (!appended.success) {
        held = null;
        return appended;
      }

      reusable.applied.push(...tail);
      return Ok(judgeRecord(reusable.line, rules));
    },
  };
}
