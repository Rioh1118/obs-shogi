import type { BoardMove, Color, Kind } from "@/shared/lib/shogi/values";
import type { LegalBoardMove } from "@/shared/lib/shogi/legalMoves";
import type { ReactNode } from "react";

import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuView } from "@/entities/game/lib/kifuView";
import type { AsyncResult } from "@/shared/lib/result";
import {
  asBranchPlan,
  type BranchPlan,
  type CursorPath,
  type KifuCursor,
} from "@/entities/kifu/model/cursor";
import type { DeleteQuery, SwapQuery } from "@/entities/kifu/model/branch";
import type { KifuHeaderChanges } from "@/entities/kifu/lib/kifuHeaderFields";

export type SelectedPosition =
  { type: "square"; x: number; y: number } | { type: "hand"; color: Color; kind: Kind };

export type TrialRow =
  { kind: "start"; sfen: string } | { kind: "move"; sfen: string; move: StandardMoveFormat };

/**
 * 検討盤の状態。メモリだけに保持し、棋譜にもファイルにも書き込まない。
 *
 * - `origin`: 検討盤に入った時点の、棋譜の局面の SFEN。手番を渡しても、局面を編集しても変わらない
 * - `rows`: 最初の要素は、手を指し始めた局面である。2番目以降の要素は、指した手である
 * - `selected`: 盤に表示している行の番号
 * - `rearranging`: 局面を編集している間は `true`。`true` の間は、盤の升を押しても指し手にならない
 */
export type TrialState = {
  readonly origin: string;
  readonly rows: readonly TrialRow[];
  readonly selected: number;
  readonly rearranging: boolean;
};

/**
 * 棋譜を盤に表示できなかった原因。`unplayable_initial` は、棋譜の `initial` から局面を
 * 作成できないことを表す。`cause` は例外の文で、診断だけに使用し、利用者に表示しない。
 */
export type KifuLoadFailure = {
  code: "unplayable_initial";
  absPath: string;
  cause: string;
};

/**
 * 盤と棋譜の状態。
 *
 * - `cursor`: 棋譜の現在の位置
 * - `branchPlan`: 手の移動で進む変化の計画。現在の位置までの選択を含む
 * - `loadedAbsPath`: 盤に表示している棋譜のパス。棋譜を盤に表示できなかった場合は、前の棋譜の
 *   パスのまま変わらない。ファイルツリーの `activeKifuPath` とは異なる場合がある
 * - `boardSeq`: 盤の棋譜が別の棋譜になった回数。棋譜を閉じても0に戻さない。名前の変更と移動では
 *   増えない。同じ棋譜であるかの判定には、`loadedAbsPath` ではなく、この値を使用する
 * - `loadFailedAbsPath`: 盤に表示できなかった棋譜のパス。次の棋譜を表示するか、棋譜を閉じると
 *   `null` になる
 * - `loadFailedSeq`: 盤に表示できなかった回数。0に戻さない。要求した時点の値より大きい場合は、その
 *   要求の後に失敗が発生している
 * - `isLoading`: 棋譜の読み込みか、操作を待たせる保存を実行している間は `true`。コメントの保存では
 *   `true` にならない
 * - `blockingWrites`: `isLoading` を `true` にする処理のうち、実行中の数
 * - `error`: 最後の失敗の文。画面には表示しない
 * - `trial`: 検討盤の状態。`null` は棋譜盤を表す
 * - `promotionAsk`: 成りの選択を待っている指し手。`null` は、待っている指し手がないことを表す
 */
export type GameContextState = {
  jkf: JKFData | null;

  cursor: KifuCursor | null;

  branchPlan: BranchPlan;

  selectedPosition: SelectedPosition | null;

  loadedAbsPath: string | null;

  boardSeq: number;

  loadFailedAbsPath: string | null;

  loadFailedSeq: number;

  isLoading: boolean;
  blockingWrites: number;
  error: string | null;

  trial: TrialState | null;

  promotionAsk: PromotionAsk | null;
};

type PromotionAsk = Omit<StandardMoveFormat, "promote">;

type PlacedPiece = { readonly kind: Kind; readonly color: Color };

/**
 * 盤と持ち駒。`board[x - 1][y - 1]` が JKF の座標 `(x, y)` の升で、`null` は駒がないことを表す。
 * `KifuPlayer` の盤の複製なので、`KifuPlayer` を移動させても変わらない。
 */
export type PiecePlacement = {
  readonly board: readonly (readonly (PlacedPiece | null)[])[];
  readonly hands: Readonly<Record<Color, readonly Kind[]>>;
};

export type LegalMove = LegalBoardMove;

/**
 * 盤に表示している局面。`changedInTrial` は、検討盤で手番を渡した局面、編集した
 * 局面と、その局面から指した局面で `true` になる。`true` の局面は、将棋の規則に反する場合がある。
 */
export type GamePosition = Pick<GameView, "hasKifu" | "currentSfen" | "currentTurn"> & {
  changedInTrial: boolean;
};

/**
 * 盤と棋譜の画面に表示する値。
 *
 * 検討盤の間は、`pieces`、`lastMove`、`legalMoves`、`currentTurn`、`currentSfen`、`canGoForward`、
 * `canGoBackward` が検討盤の選択している行の値になる。`kifu`、`currentTesuu`、`totalMoves`、
 * `currentMove`、`currentMoveText`、`currentComments` は、棋譜の現在の位置の値のまま変わらない。
 *
 * - `pieces`、`kifu`、`currentSfen`: 局面を作成できない場合は `null`
 * - `currentMove`: 開始局面と、投了などの駒を動かさない手では `undefined`
 * - `currentTesuu`: 開始局面と、棋譜がない場合は0
 * - `totalMoves`: 分岐の計画に従って進んだ手順の最後の手数
 * - `currentSfen`: SFEN の手数は1以上である
 */
export type GameView = {
  pieces: PiecePlacement | null;

  kifu: KifuView | null;

  hasKifu: boolean;

  legalMoves: LegalMove[];
  lastMove: BoardMove | null;
  currentMove: StandardMoveFormat | undefined;
  currentMoveText: string;
  currentComments: string[];
  currentTurn: Color;

  currentTesuu: number;
  totalMoves: number;
  canGoForward: boolean;
  canGoBackward: boolean;

  currentSfen: string | null;

  trial: TrialState | null;
};

export type GameAction =
  | {
      type: "game_loaded";
      payload: {
        jkf: JKFData;
        absPath: string;
        cursor: KifuCursor;
      };
    }
  | {
      type: "navigated";
      payload: {
        cursor: KifuCursor;
        branchPlan: BranchPlan;
      };
    }
  | {
      type: "jkf_replaced";
      payload: {
        jkf: JKFData;
        cursor: KifuCursor;
        branchPlan: BranchPlan;
      };
    }
  | {
      type: "jkf_restored";
      payload: {
        jkf: JKFData | null;
        cursor: KifuCursor | null;
        branchPlan: BranchPlan;
        expectedJkf: JKFData;
        restoreCursor: boolean;
      };
    }
  | {
      type: "recorded_jkf_shown";
      payload: { jkf: JKFData; absPath: string; followTip: boolean };
    }
  | {
      type: "path_renamed";
      payload: { absPath: string };
    }
  | {
      type: "set_selection";
      payload: SelectedPosition;
    }
  | {
      type: "clear_selection";
    }
  | {
      type: "write_started";
      payload: { blocking: boolean };
    }
  | {
      type: "write_ended";
      payload: { blocking: boolean };
    }
  | {
      type: "set_error";
      payload: string;
    }
  | {
      type: "load_failed";
      payload: { absPath: string };
    }
  | {
      type: "write_failed";
      payload: {
        error: string;
        expectedJkf: JKFData;
      };
    }
  | {
      type: "clear_error";
    }
  | {
      type: "trial_updated";
      payload: { trial: TrialState };
    }
  | {
      type: "trial_exited";
    }
  | {
      type: "promotion_asked";
      payload: PromotionAsk;
    }
  | {
      type: "promotion_answered";
    }
  | {
      type: "reset_state";
    };

export const initialGameState: GameContextState = {
  jkf: null,
  cursor: null,
  branchPlan: asBranchPlan([]),
  selectedPosition: null,
  loadedAbsPath: null,
  boardSeq: 0,
  loadFailedAbsPath: null,
  loadFailedSeq: 0,
  isLoading: false,
  blockingWrites: 0,
  error: null,
  trial: null,
  promotionAsk: null,
};

/**
 * 盤で決定した指し手。`from` がない場合は、持ち駒を打つ手である。`piece` は動かす前の駒の種類で、
 * 成った後の種類ではない。`promote` は、成ることができない手では `undefined` にする。
 */
export type StandardMoveFormat = {
  from?: { x: number; y: number };
  to: { x: number; y: number };
  piece: Kind;
  promote?: boolean;
  color: Color;
};

/**
 * 棋譜を保存する処理と、保存先のパス。`GameProvider` は、`absPath` が `loadedAbsPath` と異なる間は
 * `save` を呼び出さない。棋譜を切り替えている間に、前の棋譜の内容を次の棋譜のファイルに
 * 書き込まないためである。
 */
export type GamePersistence = {
  absPath: string;
  save: (jkf: JKFData) => AsyncResult<void, string>;
};

/**
 * 盤と棋譜の状態、表示する値、操作の組。
 *
 * 棋譜を変更する操作（`swapBranches`、`deleteBranch`、`setCommentsByCursor`、`rewriteHeader`）は、
 * メモリの棋譜を先に変更してから保存する。例外を発生させないで、保存の失敗を `Err` で返し、メモリの
 * 棋譜を変更する前の内容に戻す。保存を待っている間に別の変更があった場合は、戻さない。棋譜がない
 * 場合と、変更する内容がない場合は `Ok` を返す。
 *
 * `state.error` は画面に表示しないので、失敗を利用者に通知するには戻り値を使用する。
 */
export type GameContextType = {
  state: GameContextState;
  view: GameView;

  /**
   * 棋譜を盤に表示する。成功した場合は、カーソルを開始局面に移動して、検討盤と分岐の計画を
   * 破棄する。失敗した場合は `Err` を返し、前の棋譜の表示を変更しない。
   */
  loadGame: (jkf: JKFData, absPath: string) => AsyncResult<void, KifuLoadFailure>;
  resetGame: () => void;

  /**
   * 盤に表示している棋譜の保存先を、名前の変更か移動の後のパスに変更する。棋譜、カーソル、
   * `boardSeq` は変更しない。ファイルの名前の変更が完了した後に呼び出す。
   *
   * `absPath` は、盤に表示している棋譜のパスでなければならない。別の棋譜のパスを渡すと、次の
   * 保存で、盤の棋譜をそのファイルに書き込む。
   */
  renameLoadedPath: (absPath: string) => void;

  /**
   * 対局の記録の棋譜を盤に表示する。ファイルには保存しない。`absPath` が盤に表示している棋譜の
   * パスと異なる場合と、`jkf` から局面を作成できない場合は、何も変更しない。
   *
   * `followTip` が `true` の場合と、カーソルが本譜の最後の手にある場合は、新しい最後の手に
   * 移動する。該当しない場合は、同じ位置に残る。`jkf` にその位置がない場合は、本譜の最後の手に
   * 移動する。`boardSeq` は増えない。
   */
  showRecordedJkf: (jkf: JKFData, absPath: string, followTip: boolean) => void;

  goToIndex: (index: number) => void;
  nextMove: () => void;
  previousMove: () => void;
  goToStart: () => void;
  goToEnd: () => void;

  /**
   * 升を押した操作を処理する。駒の選択、選択の解除、指し手のいずれかになる。成るかどうかを
   * 選択できる手の場合は、指さないで `promotionAsk` に設定する。
   */
  selectSquare: (x: number, y: number) => Promise<void>;
  /**
   * `promotionAsk` の手を、呼び出した時点の盤（棋譜盤か検討盤）で指す。`promotionAsk` が `null` の
   * 場合は何も実行しない。
   */
  answerPromotion: (promote: boolean) => Promise<void>;
  selectHand: (color: Color, kind: Kind) => void;
  clearSelection: () => void;

  swapBranches: (q: SwapQuery) => AsyncResult<void, string>;
  deleteBranch: (q: DeleteQuery) => AsyncResult<void, string>;

  getCommentsByCursor: (cursor: CursorPath | null) => string[];
  /**
   * 画面に表示しないコメントの行であるかを返す。`getCommentsByCursor` は、該当する行も含めて返す。
   */
  isHiddenCommentLine: (line: string) => boolean;
  /**
   * 指定した位置のコメントを変更して保存する。`isLoading` を `true` にしない。`cursor` の位置が
   * 棋譜にない場合は `Err` を返す。現在の位置より後の分岐の計画は破棄する。
   */
  setCommentsByCursor: (cursor: CursorPath, comments: string[]) => AsyncResult<void, string>;
  /**
   * 棋譜の情報のうち、`changes` の項目だけを変更して保存する。変更する対象は、呼び出した時点の
   * メモリの棋譜である。盤の局面は変わらないが、現在の位置より後の分岐の計画は破棄する。
   */
  rewriteHeader: (changes: KifuHeaderChanges) => AsyncResult<void, string>;

  clearError: () => void;

  /**
   * 指定した位置に移動する。`cursor` の `forkPointers` のうち `tesuu` より後の選択は、分岐の計画に
   * 追加する。
   *
   * 指定した位置が棋譜にない場合も、エラーにならない。到達した位置は `state.cursor` で確認する。
   */
  applyCursor: (cursor: CursorPath) => void;

  /**
   * 棋譜の現在の局面を元の局面にして、検討盤に切り替える。検討盤の間と、盤に局面がない場合は、何も
   * 実行しない。
   */
  enterTrial: () => void;
  /**
   * 検討盤の局面の手番を相手に渡し、その局面を最初の行にする。検討盤ではない場合と、手番の側の玉に
   * 王手が掛かっている場合は、何も実行しない。
   */
  passTurn: () => void;
  /**
   * 局面の編集の開始と終了を切り替え、駒の選択を解除する。検討盤ではない場合は、何も実行しない。
   */
  toggleRearrange: () => void;
  /**
   * 編集した局面を検討盤に表示し、`held` を駒の選択に設定する。局面を編集していない場合は、何も
   * 実行しない。
   *
   * `sfen` の局面が表示中の局面と異なる場合は、`sfen` の局面を最初の行にして、指した手の行を
   * 破棄する。SFEN の手数は比較しないで、選択していた行の手数を使用する。
   */
  rearrangeTo: (sfen: string, held: SelectedPosition | null) => void;
  /**
   * 検討盤の行を選択する。範囲の外の番号は、最初か最後の行の番号にする。検討盤ではない場合は、何も
   * 実行しない。
   */
  selectTrialRow: (index: number) => void;
  /**
   * 検討盤を終了して、棋譜の現在の局面を表示する。検討盤の行は破棄する。検討盤ではない場合は、何も
   * 実行しない。
   */
  exitTrial: () => void;
};

/**
 * 棋譜盤で決定した指し手を、棋譜に追加してよいかを判定する処理。`accept` が `false` を返した
 * 場合は、棋譜に追加しないで、駒の選択を解除する。検討盤で指した手では呼び出さない。
 *
 * `accept` の完了を待っている間に、別の棋譜を表示した場合と、棋譜を変更した場合は、`true` を返しても
 * 追加しない。
 */
export type MoveGate = {
  accept: (move: StandardMoveFormat, line: BoardLine) => Promise<boolean>;
};

/**
 * 盤に表示している棋譜のパスと、棋譜の開始局面から現在の位置までの手順。`usiMoves` の `null` は、
 * USI の表記に変換できない手が手順にあることを表す。
 */
export type BoardLine = {
  kifuPath: string | null;
  usiMoves: string[] | null;
};

/**
 * `GameProvider` のプロパティ。
 *
 * - `persistence`: 省略した場合は、棋譜を変更する操作が `Err` になる
 * - `moveGate`: 省略した場合は、全部の指し手を棋譜に追加する
 * - `hideCommentLine`: 画面に表示しないコメントの行を判定する。省略した場合は、全部の行を表示する
 */
export type GameProviderProps = {
  children: ReactNode;
  persistence?: GamePersistence;
  moveGate?: MoveGate;
  hideCommentLine?: (line: string) => boolean;
};
