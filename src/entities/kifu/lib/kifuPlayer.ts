import { ShogiBoard } from "@/shared/lib/shogi/board";
import { moveToReadableKifu } from "@/shared/lib/shogi/notation";
import type { JKFData, JKFMove, JKFMoveMove } from "@/entities/kifu/model/jkf";
import type { ForkPointer } from "@/entities/kifu/model/cursor";

/** `goto` が1回で進める・戻る手数の上限。超えたら棋譜が壊れていると見て投げる */
const GOTO_STEP_LIMIT = 10000;

/**
 * 棋譜（JKF）を盤で再生する。今の手数と、通ってきた変化（`forkPointers`）を持つ。
 *
 * 動きは前の再生器（json-kifu-format）と同じにしてある。画面の位置（`KifuCursor`）は、この
 * 振る舞いの上に作ってある。
 *
 * - `goto` は、届かない手数や変化を求められても投げずに、届いた所で止まる。着いた所は
 *   `reachedCursor`（`playerCursor.ts`）で確認する。ただし、線に無い変化を指す位置は投げる
 * - 盤の上で指せない手に当たると、`forward` は手数を1つ進めてから投げる
 * - 変化の番号（`forkIndex`）は、その手の `forks` の添字
 */
export class KifuPlayer {
  readonly kifu: JKFData;
  readonly shogi: ShogiBoard;
  tesuu = 0;
  forkPointers: ForkPointer[] = [];
  private currentStream_: JKFMove[] | null = null;

  constructor(kifu: JKFData) {
    this.kifu = kifu;
    this.shogi = ShogiBoard.fromInitial(kifu.initial);
  }

  /** いま辿っている線。添字が手数で、0 は開始局面の要素 */
  get currentStream(): JKFMove[] {
    if (this.currentStream_ === null) this.currentStream_ = this.streamThroughForks();
    return this.currentStream_;
  }

  private streamThroughForks(): JKFMove[] {
    let stream: JKFMove[] = [];
    let moves = this.kifu.moves;
    let offset = 0;
    for (const pointer of this.forkPointers) {
      stream = stream.concat(moves.slice(0, pointer.te - offset));
      const line = moves[pointer.te - offset]?.forks?.[pointer.forkIndex];
      if (!line) throw new Error(`${pointer.te}手目に${pointer.forkIndex}番の変化がありません`);
      moves = line;
      offset = pointer.te;
    }
    return stream.concat(moves);
  }

  private moveFormatAt(tesuu: number): JKFMove | undefined {
    return this.currentStream[tesuu];
  }

  /** 1手進む。線の終わりなら `false` */
  forward(): boolean {
    const next = this.moveFormatAt(this.tesuu + 1);
    if (!next) return false;
    this.tesuu += 1;
    if (next.move) doMove(this.shogi, next.move);
    return true;
  }

  /** 1手戻る。開始局面なら `false`。戻った手より後ろの変化の選択は捨てる */
  backward(): boolean {
    if (this.tesuu <= 0) return false;
    const current = this.moveFormatAt(this.tesuu)?.move;
    if (current) undoMove(this.shogi, current);
    this.tesuu -= 1;
    this.forkPointers = this.forkPointers.filter((p) => p.te <= this.tesuu);
    this.currentStream_ = null;
    return true;
  }

  /**
   * 変化を選んで、その手数へ動く。届かなければ届いた所で止まる（投げない）。
   *
   * `forkPointers` を渡すと、今の選択と食い違う所まで戻ってから選び直す。
   */
  goto(tesuu: number, forkPointers?: ForkPointer[]): void {
    if (forkPointers) {
      let sharesPrefix = true;
      forkPointers.forEach((pointer, i) => {
        const current = this.forkPointers[i];
        if (
          sharesPrefix &&
          current &&
          current.te === pointer.te &&
          current.forkIndex === pointer.forkIndex
        ) {
          return;
        }
        sharesPrefix = false;
        this.goto(pointer.te - 1);
        this.forkAndForward(pointer.forkIndex);
      });
      if (sharesPrefix && forkPointers.length < this.forkPointers.length) {
        this.goto(this.forkPointers[forkPointers.length].te - 1);
      }
      this.goto(tesuu);
      return;
    }
    if (Number.isNaN(tesuu)) return;
    let budget = GOTO_STEP_LIMIT;
    if (this.tesuu < tesuu) {
      while (this.tesuu !== tesuu && this.forward() && budget-- > 0);
    } else {
      while (this.tesuu !== tesuu && this.backward() && budget-- > 0);
    }
    if (budget === 0) throw new Error("tesuu overflows");
  }

  /**
   * 次の手の `forkIndex` 番の変化へ入って1手進む。その変化が無ければ `false`。
   *
   * @throws {Error} 次の手が無いとき
   */
  forkAndForward(forkIndex: number): boolean {
    const next = this.moveFormatAt(this.tesuu + 1);
    if (!next) throw new Error(`${this.tesuu + 1}手目に有効な棋譜がありません`);
    const forks = next.forks;
    if (!forks || forks.length <= forkIndex) return false;
    this.forkPointers.push({ te: this.tesuu + 1, forkIndex });
    this.currentStream_ = null;
    return this.forward();
  }

  /** `tesuu` 手目までに選んだ変化 */
  getForkPointers(tesuu: number = this.tesuu): ForkPointer[] {
    return this.forkPointers.filter((p) => p.te <= tesuu);
  }

  /** 位置を1つの文字列にした観測値（`"7,[{\"te\":3,\"forkIndex\":0}]"`） */
  getTesuuPointer(tesuu: number = this.tesuu): string {
    return `${tesuu},${JSON.stringify(this.getForkPointers(tesuu))}`;
  }

  getComments(tesuu: number = this.tesuu): string[] {
    return this.moveFormatAt(tesuu)?.comments ?? [];
  }

  getMove(tesuu: number = this.tesuu): JKFMoveMove | undefined {
    return this.moveFormatAt(tesuu)?.move;
  }

  /** いま辿っている線の最後の手数 */
  getMaxTesuu(): number {
    return this.currentStream.length - 1;
  }

  /** `tesuu` 手目の手の読み。0 は「開始局面」 */
  getReadableKifu(tesuu: number = this.tesuu): string {
    if (tesuu === 0) return "開始局面";
    const element = this.moveFormatAt(tesuu);
    return element ? moveToReadableKifu(element) : "";
  }
}

/** 盤に1手を指す。`from` が無ければ打つ */
export function doMove(board: ShogiBoard, move: JKFMoveMove): void {
  if (!move.to) return;
  if (move.from) board.move(move.from.x, move.from.y, move.to.x, move.to.y, move.promote);
  else board.drop(move.to.x, move.to.y, move.piece, move.color);
}

/** `doMove` を戻す */
export function undoMove(board: ShogiBoard, move: JKFMoveMove): void {
  if (!move.to) return;
  if (move.from)
    board.unmove(move.from.x, move.from.y, move.to.x, move.to.y, move.promote, move.capture);
  else board.undrop(move.to.x, move.to.y);
}
