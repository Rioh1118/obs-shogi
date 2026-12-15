/**
 * 1手ごとの終局を判定する。
 *
 * `moveDecided` を受けた側が呼ぶ。`null` が返ったときだけ `continueGame` を返してよい。
 * どちらも返さないと Rust は裁定待ちのまま止まり、`RULING_TIMEOUT` で対局が終わる
 * （`entities/game-session/api/tauri.ts`）。
 *
 * 利用者に見せる文言はここで決めない。返すのは種別と勝者だけで、`endGameByRule` に渡す
 * `detail` の綴りは呼び出し側が決める。理由は `KifuLoadFailure`（`entities/game/model/types.ts`）
 * と同じで、ライブラリの英文や内部の語を外へ出すと、tier と文言を決める場所が呼び出し側ごとに分かれる。
 *
 * 27点法と24点法はここに入らない。どちらも宣言の規則で、条件を満たしただけでは
 * 終局しない。宣言の可否は `judgeDeclaration`（`jishogiDeclaration.ts`）が持つ。
 *
 * ルールの持ち主は2つに割れている。詰みと手詰まりの判定は盤の表示と同じ合法手の生成
 * （`moveValidation.ts`）、千日手と連続王手は oxshogi の版とカーソルが持つ
 * （`docs/state-transitions/game-session.md` の「責任の切れ目」）。
 *
 * TODO(#536): 2つの合法性の判定が割れた手は、ここで `unplayable_move` になって対局を終える。
 *
 * `judgeGameOutcome` の値段は手数に比例する。呼ばれるたびに棋譜の開始局面から版を組み直すので、
 * 1回が実測で 100手 4.6ms / 400手 16ms / 2000手 60ms。毎手呼ぶと合計は2乗で効き、
 * 400手の対局を通しで裁定すると 2.8 秒になる。**毎手呼ぶ側は `createOutcomeJudge` を使うこと。**
 * 消えるのは組み直しの分だけ（同じ400手で約2ms）で、1手ごとの
 * `hasLegalMove` と千日手の判定は残る（同じ400手で約7ms）。
 */
import { Color } from "@/shared/lib/shogi/values";
import { createMoveByUSI, isValidSFEN, Record as OxRecord, RecordCursor } from "oxshogi";
import { oppositeColor, ShogiBoard } from "@/shared/lib/shogi/board";

import type { Side } from "@/entities/game-session";
import { Err, Ok, type Result } from "@/shared/lib/result";
import type { GameRules, JishogiRule } from "./gameRules";
import { hasLegalMove } from "./moveValidation";
import { sideToColor, colorToSide } from "./ruleColor";
import { isPrefixOf, isUsiMove } from "./usiMove";

/**
 * 終局の種別
 *
 * 投了、時間切れ、中断は入らない。Rust が決めるので裁定として返す機会が無い（`GameOverReason`）。
 */
export type GameOutcomeKind =
  /** 詰み。手番側に合法手が無く、王手がかかっている */
  | "checkmate"
  /**
   * 手詰まり。手番側に合法手が無く、王手はかかっていない。
   *
   * **詰みと分けてあるのは棋譜に落とす綴りが違うため**（`TSUMI` に寄せられない）。
   * 勝敗の付き方は詰みと同じで、指せなくなった側が負け
   */
  | "stalemate"
  /** 千日手。同一局面が4回現れた */
  | "repetitionDraw"
  /** 連続王手の千日手。王手を続けた側の反則負け */
  | "perpetualCheck"
  /** トライルール。玉が相手玉の初期位置に着いた */
  | "tryRule"
  /** 最大手数（`GameRules.maxMoves`）に達した */
  | "maxMoves";

export type GameOutcome = {
  kind: GameOutcomeKind;
  /**
   * 引き分けなら null。`endGameByRule` にそのまま渡せる形で返す。
   *
   * `Color` で返さないのは `Color.Black` が `0` だから
   * （`ruleColor.ts`）。`winner ? … : 引き分け` と書かれた瞬間に
   * 先手勝ちが引き分けに潰れ、tsc は通してしまう
   */
  winner: Side | null;
};

/**
 * 局面を組み立てられなかった失敗。**「まだ終わっていない」と混ぜないこと**
 *
 * 渡された指し手列からいまの局面を再現できていない。Rust の検算は列の形しか見ないので
 * `continueGame` は通るが、次の裁定も同じ手で落ち続け、詰みも千日手も二度と立たない。
 * 終局にして利用者に見せるほかない。
 *
 * 「その手が反則だった」を受けるフォールバックではない。盤で指す手は `view.legalMoves` を通るが、
 * エンジンの手の合法性を裁定の前に見る経路はまだ無い。ここまで来た反則手は、その検査を
 * 通っていないか、盤（`moveValidation.ts`）と oxshogi の答えが割れたかのどちらかで、どちらも反則負けにはできない。
 * `GameOutcomeKind` に反則の種別が無いので、誰の反則かをこの型は表せない。
 *
 * TODO(#536): エンジンの反則手を、誰の反則かが分かる形で終局させる。
 */
export type GameOutcomeFailure =
  | { code: "unplayable_start_sfen"; startSfen: string }
  | {
      code: "unplayable_move";
      usiMove: string;
      ply: number;
      /**
       * その手を指す**直前**の局面。詰まった場所を盤に出すために持たせてある。
       * これが無いと利用者へ言えるのは「N手目の xxxx が指せない」までで、
       * どこまで進んでいたのかを見せられない
       */
      sfen: string;
    };

export type GameProgress = {
  /**
   * 棋譜の開始局面。`GameSettings.startSfen` と同じもので、同じく `startpos` は受け付けない
   */
  startSfen: string;
  /**
   * 棋譜の開始局面から現在までの USI 指し手。`continueGame` に渡す列と同じもの。
   * 途中局面から始めた対局なら `GameSettings.initialMoves` も含む
   */
  usiMoves: readonly string[];
};

/**
 * 対局の間ずっと持ち回る判定器。棋譜を開始局面から組み直さず、進んだ分だけ積む
 *
 * 値段の実測はこのファイルの冒頭にある。
 *
 * **前に裁定した列の続きでなければ、黙って組み直す。** 別の対局が始まった、
 * 途中局面が変わった、前の裁定が落ちた、のどれも「続きではない」で同じ扱いにする。
 * 積みかけの `Record` は捨てる（残すと、次の裁定が続きだと思って更に積む）。
 */
type OutcomeJudge = {
  judge(progress: GameProgress, rules: GameRules): Result<GameOutcome | null, GameOutcomeFailure>;
};

/** 積んである棋譜と、それを組んだ材料 */
type HeldRecord = {
  startSfen: string;
  /** 積んだ指し手。`line` に入っているものと必ず一致する */
  applied: string[];
  line: PlayedLine;
};

/** 積んだ版と、その末尾にいるカーソル。版は手を足すたびに新しくなる */
type PlayedLine = { record: OxRecord; cursor: RecordCursor };

/** トライルールの到達点は相手玉の初期位置。先手なら5一、後手なら5九 */
function trySquareOf(color: Color): { usi: string; x: number; y: number } {
  return color === Color.Black ? { usi: "5a", x: 5, y: 1 } : { usi: "5i", x: 5, y: 9 };
}

/**
 * `color` が直前の手でトライを成立させたか。
 *
 * **盤の上に玉が在ることだけで判定しない。** 途中局面から始める対局
 * （`GameSettings.startSfen` は平手に限らない）で、棋譜の開始局面の SFEN が既に先手玉5一なら、
 * 先手が何を指してもその直後に成立してしまう。成立するのはその手で着いたときだけ。
 *
 * 着けた時点で「取られない」ことは検査済み。`appendMoves` の `record.append` が
 * 合法手しか積まないので、`color` の手番が終わった直後に `color` の玉が
 * 王手されている局面は組み立てられない。
 */
function reachedTrySquare(shogi: ShogiBoard, color: Color, usiMoves: readonly string[]): boolean {
  const square = trySquareOf(color);
  const lastUsiMove = usiMoves.length === 0 ? null : usiMoves[usiMoves.length - 1];
  if (lastUsiMove === null || !lastUsiMove.endsWith(square.usi)) return false;

  // 玉以外もその地点へ動ける。着いたのが玉であることを盤で検査する
  const piece = shogi.get(square.x, square.y);
  return !!piece && piece.color === color && piece.kind === "OU";
}

/**
 * 設定が「宣言を待たずに終局させる」持将棋の規則なら、その終局を返す。
 *
 * `switch` で書くのは、`JishogiRule` に値を足した人に tsc で選ばせるため。`=== "try"` の形だと
 * 新しい規則が素通りし、自動で終わるはずの対局が最大手数まで続く。
 */
function judgeAutomaticJishogi(
  shogi: ShogiBoard,
  lastMover: Color,
  usiMoves: readonly string[],
  rule: JishogiRule,
): GameOutcome | null {
  switch (rule) {
    case "try":
      return reachedTrySquare(shogi, lastMover, usiMoves)
        ? { kind: "tryRule", winner: colorToSide(lastMover) }
        : null;
    // 宣言の規則。条件を満たしただけでは終局しないので、ここでは何も返さない
    case "general24":
    case "general27":
    case "none":
      return null;
  }
}

/**
 * `line` の末尾へ指し手を積む。`basePly` は既に積んである手数で、落ちたときの手数の表示に使う。
 *
 * **途中で落ちたら `line` は積みかけのまま。** 呼び出し側が捨てること。
 */
function appendMoves(
  line: PlayedLine,
  usiMoves: readonly string[],
  basePly: number,
): Result<void, GameOutcomeFailure> {
  for (const [index, usiMove] of usiMoves.entries()) {
    const failure = { code: "unplayable_move", usiMove, ply: basePly + index + 1 } as const;
    // `createMoveByUSI` は先頭から読める分だけ解釈して余りを捨てるので、`7g7f7f` が `7g7f` として通る。
    // 指し手列の権威はこちら側なので、通すと盤は `7g7f` を、エンジンは元の文字列を解釈して別の局面を進む
    // 積んだ後では `cursor.position` が次の局面になり、「その手を指す直前」を指せなくなる
    const before = line.cursor.position;
    if (!isUsiMove(usiMove)) return Err({ ...failure, sfen: before });
    const move = createMoveByUSI(before, usiMove);
    if (!move) return Err({ ...failure, sfen: before });
    try {
      // 指せない手（王手の放置、打ち歩詰めなど）は投げる。投げたらカーソルは動かない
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

  // 1手ずつ積む。USI の手順をまとめて読むと、読めない指し手の所で黙って打ち切られ、
  // 短い局面を「現在局面」と誤って裁定する
  const record = new OxRecord(progress.startSfen);
  const line = { record, cursor: new RecordCursor(record) };
  const appended = appendMoves(line, progress.usiMoves, 0);
  return appended.success ? Ok(line) : appended;
}

/**
 * 組み上がった版の現在局面を裁定する。
 *
 * 判定の順は勝敗が付くものが先。詰んだ局面は、最大手数に達していても
 * 引き分けにしない。千日手も最大手数より先に立つ。
 */
function judgeRecord(
  line: PlayedLine,
  usiMoves: readonly string[],
  rules: GameRules,
): Result<GameOutcome | null, GameOutcomeFailure> {
  const shogi = ShogiBoard.fromSfen(line.cursor.position);
  const toMove = shogi.turn;
  const lastMover = oppositeColor(toMove);

  if (!hasLegalMove(shogi, toMove)) {
    return Ok({
      kind: shogi.isCheck(toMove) ? "checkmate" : "stalemate",
      winner: colorToSide(lastMover),
    });
  }

  const jishogi = judgeAutomaticJishogi(shogi, lastMover, usiMoves, rules.jishogiRule);
  if (jishogi !== null) return Ok(jishogi);

  if (line.cursor.repetition) {
    // `perpetualCheck` が返すのは王手を続けた側、つまり反則負けになる側
    const checking = line.cursor.perpetualCheck;
    return Ok(
      checking === undefined
        ? { kind: "repetitionDraw", winner: null }
        : {
            kind: "perpetualCheck",
            winner: colorToSide(oppositeColor(sideToColor(checking))),
          },
    );
  }

  if (rules.maxMoves > 0 && usiMoves.length >= rules.maxMoves) {
    return Ok({ kind: "maxMoves", winner: null });
  }

  return Ok(null);
}

/** 現在局面が終局かを判定する。終わっていなければ `null`。判定の順は `judgeRecord` の doc */
export function judgeGameOutcome(
  progress: GameProgress,
  rules: GameRules,
): Result<GameOutcome | null, GameOutcomeFailure> {
  const built = buildRecord(progress);
  return built.success ? judgeRecord(built.data, progress.usiMoves, rules) : built;
}

/**
 * `progress` が積んである棋譜の続きかを返す。
 *
 * 末尾と長さだけで決めない。途中の手が入れ替わった列でも通ってしまい、
 * 積んである棋譜とは別の局面を「現在局面」として裁定することになる
 * （Rust 側が `accept_continue` で接頭辞を丸ごと見ているのと同じ理由）。
 */
function isContinuation(held: HeldRecord, progress: GameProgress): boolean {
  return held.startSfen === progress.startSfen && isPrefixOf(held.applied, progress.usiMoves);
}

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
        return judgeRecord(held.line, progress.usiMoves, rules);
      }

      const tail = progress.usiMoves.slice(reusable.applied.length);
      const appended = appendMoves(reusable.line, tail, reusable.applied.length);
      if (!appended.success) {
        held = null;
        return appended;
      }

      reusable.applied.push(...tail);
      return judgeRecord(reusable.line, progress.usiMoves, rules);
    },
  };
}
