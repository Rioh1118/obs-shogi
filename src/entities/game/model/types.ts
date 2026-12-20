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

/**
 * 検討盤の一覧の1行。どの行も局面の SFEN を持つ。
 *
 * `start` は0番の、手を指し始めた局面。手番を渡すか局面を編集すると、その局面の `start` 1行に置き換わる
 * （一覧に残すのは指した手だけ。仕様の判断 S14）。
 */
export type TrialRow =
  { kind: "start"; sfen: string } | { kind: "move"; sfen: string; move: StandardMoveFormat };

/**
 * 検討盤。開いている棋譜の局面を写し、棋譜に何も書かずに試す一時の盤
 * （`docs/spec/features/trial-board.md`）。メモリにだけ置き、保存しない。
 */
export type TrialState = {
  /** 元の局面（入ったときの棋譜の局面）。手番を渡しても駒を置き直しても変わらない */
  readonly origin: string;
  /** 0番が手を指し始めた局面（元の局面か、変えた局面）。1番からが指した手 */
  readonly rows: readonly TrialRow[];
  /** 盤に出している行の番号 */
  readonly selected: number;
  /**
   * 駒を置き直している間か。この間、盤を押すのは指し手でなく置き直しになり、
   * 掴んでいるものは `selectedPosition` が持つ（`docs/spec/features/trial-board.md` の「局面を編集」）
   */
  readonly rearranging: boolean;
};

/**
 * 盤に載せられなかった理由。呼び出し側はtier と文言を `code` から決める。
 *
 * 例外の `message` は開発者向けの文なので、そのまま渡すと呼び出し側が自前の文言を書き、
 * tier と文言を決める場所が分かれる。`entities/file-tree` の `describeFsError` と同じ形にする。
 *
 * `cause` は診断のためだけに持つ。内部の語が混ざるので利用者に出さない。
 */
export type KifuLoadFailure = {
  /** `initial` から局面を組めない（`game.md` の E16） */
  code: "unplayable_initial";
  absPath: string;
  cause: string;
};

export type GameContextState = {
  jkf: JKFData | null;

  /** 現在局面 */
  cursor: KifuCursor | null;

  /**
   * 将来の forward / goToIndex / goToEnd で使う進路計画
   * 現在地点までの forkPointers も含む
   */
  branchPlan: BranchPlan;

  selectedPosition: SelectedPosition | null;

  /**
   * 盤に載っている棋譜のパス。
   *
   * 動くのは `game_loaded`、`reset_state`、`path_renamed` だけなので、載せられなかったとき
   * （`game.md` の E16）は前の棋譜を指したまま残る。
   *
   * ツリーの `activeKifuPath` とはずれる。あちらは構文として読めた時点で進み、
   * 盤に載るかは `loadGame` の `buildPlayer` まで来ないと分からない。
   * いま画面に出ている棋譜を問うならこちら、ツリーが開いたパスを問うならあちらを読む。
   */
  loadedAbsPath: string | null;

  /**
   * 盤の中身が入れ替わった回数。単調増加で、戻らない。
   *
   * 進むのは `game_loaded` と `reset_state`。`path_renamed` では進まない。
   * 改名と移動で変わるのは名前だけで、盤に並んでいるものは同じ。
   *
   * **「まだ同じ棋譜か」を問う読み手は、`loadedAbsPath` でなくこちらを見る。**
   * あちらは改名で動くので、パスの変化を別の棋譜と読むと、名前を直しただけで
   * その棋譜に紐づけて開いていたものが捨てられる。読み手は次の3つ。
   *
   * - `useResetOrientationOnKifuChange`（向きを落とすか）
   * - `KifuStreamList`（開いているポップオーバー・確認ダイアログを閉じるか）
   * - `KifuCommentNote`（書きかけの本文を、いまの棋譜へ書いてよいか）
   *
   * 名前そのものを問う読み手は `loadedAbsPath` を見る（`FileNode` の `canSkipReopen`、
   * `useHeaderCenterInfo`、`usePositionHitNavigation`）。
   *
   * 閉じても戻さない。戻すと、写しておいた値と同じ回数で別の入れ替わりが観測されうる。
   */
  boardSeq: number;

  /**
   * 盤に載せられなかった棋譜のパス（`game.md` の E16）。載るまで、または閉じるまで残る。
   *
   * `loadedAbsPath` が動かないことでは代用できない。読み込みの最中も
   * 「まだ載っていない」なので、失敗と区別が付かない。
   *
   * `error` と別に持つのは、あちらが文字列でパスを持たないため。
   * どのファイルの失敗かが分からないと、待っている要求と突き合わせられない。
   */
  loadFailedAbsPath: string | null;

  /**
   * `loadFailedAbsPath` が立った回数。単調増加で、戻らない。
   *
   * パスだけでは「いつ失敗したか」が分からない。待っている側は要求を出した時点の値を
   * 写しておき、それより進んでいるときだけ自分の要求が落ちたと読む
   * （`usePositionHitNavigation`）。
   *
   * フラグを試行の開始で落とす形では足りない。ツリーから開く経路は `openKifuNode` が
   * ディスクを読み終えるまで `loadGame` に届かないので、その間に走った effect が
   * 前の失敗のフラグを読む。
   */
  loadFailedSeq: number;

  /**
   * 利用者を待たせている書き込みが1つ以上あるか。`blockingWrites > 0` と同じ値。
   *
   * 棋譜を書き換える操作（行の操作のメニュー、分岐の入れ替えと削除）はこれを見て止まる。
   * 行を押して局面を移る操作は止めない。コメントの自動保存は打鍵が止まった 900ms 後に
   * 走り、次の手を押す瞬間と重なるので、止めると押した手が合図も無く捨てられる。
   *
   * 真偽値のまま `finally` で降ろさない。書き込みは並行して起動しうるので、
   * 先に終わった1つが降ろすと、残りの書き込みの最中に確認ダイアログが押し直せる状態へ戻る。
   */
  isLoading: boolean;
  /** 利用者を待たせている書き込みの本数。`isLoading` を導く */
  blockingWrites: number;
  error: string | null;

  /**
   * 検討盤。`null` なら棋譜盤。
   *
   * 消えるのは `trial_exited`、`game_loaded`、`reset_state`、`navigated`（棋譜の位置を動かす操作は
   * 検討盤を終えてから効く）。棋譜を書き換えても局面を動かさない書き込み（コメント、ヘッダ）と、
   * 改名・載せられなかったときは残る（`docs/state-transitions/game.md` の T1 の列）。
   */
  trial: TrialState | null;

  /**
   * 成るか成らないかの答えを待っている手。`null` なら待っていない。
   *
   * 立てるのは `selectSquare`、降ろすのは `answerPromotion` と `gameReducer` の `boardChanged`、
   * state を組み直す `game_loaded` と `reset_state`。
   * 何で消えて何で残るかは `docs/state-transitions/game.md` の「成りの待ち」。
   */
  promotionAsk: PromotionAsk | null;
};

type PromotionAsk = Omit<StandardMoveFormat, "promote">;

type PlacedPiece = { readonly kind: Kind; readonly color: Color };

/**
 * 盤に並んでいる駒と持ち駒。
 *
 * 再生器の盤を写した値で、再生器とは共有しない。再生器は手を進めると盤を書き換えるので、
 * 共有すると、描いている最中の値が黙って別の局面に変わりうる。
 */
export type PiecePlacement = {
  /** `board[x - 1][y - 1]` が JKF の座標 `(x, y)` の升。空の升は `null` */
  readonly board: readonly (readonly (PlacedPiece | null)[])[];
  readonly hands: Readonly<Record<Color, readonly Kind[]>>;
};

export type LegalMove = LegalBoardMove;

/**
 * `GameView` のうち、局面が変わったときだけ変わる欄。
 * `changedInTrial` は、盤の局面が検討盤で変えた局面か、そこから指した局面か。
 * そうした局面は反則のことがあり、エンジンに渡す前に断りを見る（`features/trial-board`）。
 * 元の局面のままの検討盤は棋譜盤と同じ局面なので、偽になる。
 */
export type GamePosition = Pick<GameView, "hasKifu" | "currentSfen" | "currentTurn"> & {
  changedInTrial: boolean;
};

/**
 * 盤と棋譜の画面の値。
 *
 * **欄は2種類ある。** 検討盤の間、盤の局面の欄（`pieces` `lastMove` `legalMoves` `currentTurn`
 * `currentSfen` `canGoForward` `canGoBackward`）は検討盤の選んでいる行の局面になり、
 * 棋譜の位置の欄（`kifu` `currentTesuu` `totalMoves` `currentMove` `currentMoveText` `currentComments`）は
 * 棋譜のまま（元の局面の位置）。盤に出ている局面を問うなら前者を読む。
 */
export type GameView = {
  /** 局面を組み立てられない間は `null` */
  pieces: PiecePlacement | null;

  /**
   * 盤に出ている棋譜から画面の値を作る関数の組（`createKifuView`）。局面を組み立てられない間は、`state.jkf` が有っても `null`。
   *
   * 棋譜の全体かヘッダを読む画面はこれを読み、
   * 盤が空のときに棋譜だけを出さない。棋譜が替わったときだけ別の値になる。
   */
  kifu: KifuView | null;

  /** 盤に載せられる棋譜があるか。いまは `kifu !== null` と同じ値になる */
  hasKifu: boolean;

  legalMoves: LegalMove[];
  lastMove: BoardMove | null;
  /** いまの局面に至った手。開始局面と、投了などの指し手の無い要素では `undefined` */
  currentMove: StandardMoveFormat | undefined;
  /** いまの手の日本語の表記。開始局面では `開始局面`、棋譜が無ければ空 */
  currentMoveText: string;
  currentComments: string[];
  currentTurn: Color;

  /** いまの手数。開始局面と、棋譜が無いときは 0 */
  currentTesuu: number;
  /** branchPlan を考慮した終端手数 */
  totalMoves: number;
  canGoForward: boolean;
  canGoBackward: boolean;

  /**
   * 盤に出ている局面の SFEN。棋譜盤では棋譜のカーソルの局面、検討盤では選んでいる行の局面
   * （型の doc の「盤の局面の欄」）。駒の選択には依存しない。
   * 手数フィールドは常に 1 以上（SFEN の手数は 1 始まり）。
   * 局面を組み立てられない間は null。
   */
  currentSfen: string | null;

  /** 検討盤。`null` なら棋譜盤（`GameContextState` の `trial`） */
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
        /**
         * 戻す前に置いたはずの棋譜。いまの `jkf` がこれでなければ戻さない。
         *
         * 書き込みを待っている間に、別のファイルの読み込みや次の手が入る。無条件に戻すと、
         * その編集や読み込みが消える。
         * `cloneJkf` も `loadGame` も必ず新しいオブジェクトを作るので、参照の同一性で判定できる。
         */
        expectedJkf: JKFData;
        /**
         * カーソルも戻すか。
         *
         * 局面を動かさない書き込み（コメント）では戻さない。戻すと、書き込みを
         * 待っている間に利用者が進めた手数まで巻き戻り、盤と一覧が黙って戻る。
         * 指した手の巻き戻しは「その手を取り消す」なので戻す。
         *
         * **`false` にしてよいのは、棋譜の形（`moves` / `forks`）を変えない書き込みだけ。**
         * 形を変える書き込みで `false` にすると、進んだカーソルと戻した棋譜が組み合わさり、
         * `buildPlayer` が throw して盤が「棋譜ファイルを選択してください」に落ちる。
         * いま `false` が渡るのは `setCommentsByCursor` だけで、`comments` しか触らない。
         */
        restoreCursor: boolean;
      };
    }
  /**
   * 対局の記録の書き手が書いた中身を、保存せずに盤へ出す。
   *
   * `absPath` が盤に載っている棋譜でなければ受けない。突き合わせを reducer で行うのは、
   * 呼び出し側が待っている間に別の棋譜が載っても、その棋譜へ対局の中身を出さないため。
   * `boardSeq` は進めない（`path_renamed` と同じ理由）。
   */
  | {
      type: "recorded_jkf_shown";
      payload: { jkf: JKFData; absPath: string; followTip: boolean };
    }
  /**
   * 盤に載っている棋譜が改名または移動された。張り替えるのは宛先だけ。
   *
   * 盤に並んでいるものは変わらないので `jkf` / `cursor` / `branchPlan` に触らない。
   * 載せ直すと、file-tree が開いた時点で持った `jkfData` で置き換わり、
   * 盤も棋譜一覧もカーソルもその時点まで戻る。
   *
   * 宛先は動かす。`persistence.absPath` は新しいパスで組み直されるので、
   * `loadedAbsPath` を据え置くと `persistIfPossible` の突き合わせが一致しなくなり、
   * 以後の書き込みが全部止まる。
   */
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
  // 真偽値でなく数える。並行する書き込みのうち先に終わった1つが「操作中」を解くため
  // （`isLoading` の doc）。
  // 撃った回数と同じだけ、**同じ `blocking` で** `write_ended` を撃つこと（`finally` で1回）。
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
  /**
   * 盤に載せられなかった（E16）。`error` と違いどのファイルかを持つので、
   * その棋譜を待っている側が要求を捨てられる。
   */
  | {
      type: "load_failed";
      payload: { absPath: string };
    }
  // 書き込みが失敗したときの `set_error`。待っている間に棋譜が別物に
  // なっていたら積まない（`jkf_restored` の `expectedJkf` と同じ判定）。
  | {
      type: "write_failed";
      payload: {
        error: string;
        /** 書こうとした棋譜。いまの `jkf` がこれでなければ、この失敗は積まない */
        expectedJkf: JKFData;
      };
    }
  | {
      type: "clear_error";
    }
  /** 検討盤に入る、行を足す、行を選ぶ。駒の選択は消す */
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

export type StandardMoveFormat = {
  from?: { x: number; y: number };
  to: { x: number; y: number };
  piece: Kind;
  promote?: boolean;
  color: Color;
};

export type GamePersistence = {
  /**
   * `save` が書き込む先。
   *
   * `persistence` は `activeKifuPath`（file-tree 側）から組まれ、`state.loadedAbsPath` が
   * 追いつくのは橋渡しの effect が走った後になる。このずれの中で書くと
   * **前の棋譜が新しいファイルへ入る**ので、突き合わせられるように宛先を値で持たせる。
   */
  absPath: string;
  save: (jkf: JKFData) => AsyncResult<void, string>;
};

export type GameContextType = {
  state: GameContextState;
  view: GameView;

  /**
   * 棋譜を盤に載せる。投げず、載せられなければ `Err` で `KifuLoadFailure` が返る。
   *
   * `state.error` にも積むが、それを描く部品は無い。伝えるのはこの戻り値を読む側の仕事で、
   * 捨てると盤も棋譜一覧も前の棋譜のまま何も出ない（`failure-surfacing.md` の F-31）。
   */
  loadGame: (jkf: JKFData, absPath: string) => AsyncResult<void, KifuLoadFailure>;
  resetGame: () => void;

  /**
   * 盤に載っている棋譜の宛先だけを、改名または移動の後のパスへ張り替える。
   * ディスクの改名は済んでいる前提で、盤、カーソル、分岐の選択、`boardSeq` は動かない。
   *
   * **同じ棋譜であることを検査してから呼ぶこと。** 検査できるのは
   * `GameFileTreeBridge` だけで、ツリーが持つ `jkfData` の同一性がその根拠
   * （`entities/file-tree` の `jkfData` の doc）。別の棋譜を指して呼ぶと
   * `persistIfPossible` の突き合わせが通り、盤の棋譜が別のファイルへ書き込まれる。
   */
  renameLoadedPath: (absPath: string) => void;

  /**
   * 対局の記録の中身を盤に出す。**保存しない。** 記録先のファイルを書くのは記録の書き手だけで、
   * 盤が書くと手ごとの消費時間が消える（`docs/spec/features/game-play.md` の「記録先のファイルを書く者」）。
   *
   * `absPath` が盤に載っている棋譜のときだけ入れ替え、それ以外は何もしない。
   * 盤は、`followTip` が真か本譜の最後の手に居たなら新しい最後の手へ進み、それ以外は同じ手順の位置に留まる。
   * 載せた直後の盤は棋譜の開始局面に居るので、載せた後の最初の1回は `followTip` を真にして渡す。
   * `jkf` を組めなければ何もしない。`boardSeq` は進まない。
   */
  showRecordedJkf: (jkf: JKFData, absPath: string, followTip: boolean) => void;

  goToIndex: (index: number) => void;
  nextMove: () => void;
  previousMove: () => void;
  goToStart: () => void;
  goToEnd: () => void;

  /** 升の押下。成れる手は指さずに `promotionAsk` を立て、答えを `answerPromotion` で受ける */
  selectSquare: (x: number, y: number) => Promise<void>;
  /** `promotionAsk` の手を、答えた時点の盤（検討盤か棋譜か）へ指す。待っていなければ何もしない */
  answerPromotion: (promote: boolean) => Promise<void>;
  selectHand: (color: Color, kind: Kind) => void;
  clearSelection: () => void;

  // 棋譜を書き換える操作。どれも throw せず、失敗は `Err` で返る。
  //
  // `state.error` にも積むが、それを描く部品はまだ無い。
  // 戻り値を捨てると、書けなかったことが利用者にも呼び出し側にも届かない。
  // 捨てるのが正しい呼び出しは `// async-result-ignored: <理由>` を付けること
  // （`src/__tests__/asyncResultUse.test.ts`）。
  //
  // `Ok` は棋譜が意図どおりになったことを表す。変える必要が無かった場合も `Ok` を返す。
  swapBranches: (q: SwapQuery) => AsyncResult<void, string>;
  deleteBranch: (q: DeleteQuery) => AsyncResult<void, string>;

  getCommentsByCursor: (cursor: CursorPath | null) => string[];
  /**
   * 画面に出さないコメントの行か（`GameProvider` の `hideCommentLine`）。棋譜は変えない。
   * コメントを画面に出す部品は、当たる行を除いて出す
   */
  isHiddenCommentLine: (line: string) => boolean;
  setCommentsByCursor: (cursor: CursorPath, comments: string[]) => AsyncResult<void, string>;
  /**
   * 棋譜のヘッダを書き換えて保存する。変えた欄（`changes`）を、呼んだ時点のメモリの棋譜のヘッダに当てる。
   *
   * 利用者を待たせる書き込みなので `isLoading` を立てる。局面は動かさない。
   * カーソルより先で選んである変化の計画は、コメントの保存と同じく消える（`replaceJkf` が計画をカーソルから組み直す）。
   * 書けなかったら、待つ間に別の書き込みが棋譜を置き換えていない限り、書き換える前へ戻す。
   */
  rewriteHeader: (changes: KifuHeaderChanges) => AsyncResult<void, string>;

  clearError: () => void;

  /**
   * 指定の位置へ盤を移す。
   *
   * `CursorPath` を取るのは `tesuuPointer` を読まないから。着いた先の
   * `KifuCursor` は `cursorFromPlayer` が player から作り直す。要求した局面に
   * 着いたかは `state.cursor` を見ること。
   *
   * `cursor.tesuu` より先の `ForkPointer` は捨てずに `branchPlan` へ引き継ぐ。
   */
  applyCursor: (cursor: CursorPath) => void;

  /**
   * 棋譜のいまの局面を元の局面として、検討盤に入る。一覧は元の局面の行だけ。
   * 検討盤にいるとき、盤に局面が無いときは何もしない。棋譜には何も書かない。
   */
  enterTrial: () => void;
  /**
   * 盤の局面の手番を相手に渡し、その局面から検討盤の一覧をやり直す。検討盤にいないとき、
   * 手番の側の玉に王手がかかっているときは何もしない。棋譜には何も書かない。
   */
  passTurn: () => void;
  /** 局面を編集する切り替えを入り切りする。掴んでいた駒は離す。検討盤にいなければ何もしない */
  toggleRearrange: () => void;
  /**
   * 置き直した局面 `sfen` と、置き直しで掴んでいるもの `held` を検討盤に載せる。
   * `sfen` が盤の局面と違えば、その局面から一覧をやり直す（手数の欄は選んでいた行のまま）。
   * 置き直しをしていなければ何もしない。局面の組み方は呼び出し側（`features/trial-board`）が持つ。
   */
  rearrangeTo: (sfen: string, held: SelectedPosition | null) => void;
  /** 検討盤の一覧の行を選ぶ。検討盤にいなければ何もしない */
  selectTrialRow: (index: number) => void;
  /** 棋譜盤に戻る。盤は棋譜の、入る前の局面に戻る。検討盤にいなければ何もしない */
  exitTrial: () => void;
};

/**
 * 盤で決まった手を、棋譜へ積む前に通すかを決める判定。
 *
 * 対局の記録先の棋譜では、盤に積ませずに Rust へ出すために要る。積むのは記録の書き手
 * （`features/game-record`）で、採られた手は `showRecordedJkf` で盤に出る。盤は手番の所有者を
 * 見ないので、これが無いと相手の手番でも積んで自動保存まで走る。
 *
 * 注入で受けるのは、対局（`entities/game-session`）を知っているのが上の層だから。
 * ここから読むと互いを読み合う組ができる。
 */
export type MoveGate = {
  /** `false` なら積まない */
  accept: (move: StandardMoveFormat, line: BoardLine) => Promise<boolean>;
};

/**
 * 盤がいま辿っている線。`MoveGate` はこれだけで対局の先端かを判じる。
 *
 * 手数は渡さない。同じ深さの別の線と見分けが付かないので、
 * `MoveGate` が対局の次の1手と分岐で指した手を取り違える。
 */
export type BoardLine = {
  /**
   * 盤にいま載っている棋譜。対局は棋譜が入れ替わっても走り続けるので、
   * 別の棋譜を触っているだけの操作を止めないために渡す。
   */
  kifuPath: string | null;
  /** 棋譜の開始局面からの USI の綴り。綴れない手があれば `null`（`lineUsiMoves`） */
  usiMoves: string[] | null;
};

export type GameProviderProps = {
  children: ReactNode;
  persistence?: GamePersistence;
  /** 省略すると素通しになる。対局を知らない呼び出し側（テスト）はそのまま指せる */
  moveGate?: MoveGate;
  /** 画面に出さないコメントの行。省略すると全部出す（`isHiddenCommentLine`） */
  hideCommentLine?: (line: string) => boolean;
};
