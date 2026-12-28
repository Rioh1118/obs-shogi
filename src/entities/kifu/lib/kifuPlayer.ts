import { ShogiBoard } from "@/shared/lib/shogi/board";
import { moveToReadableKifu } from "@/shared/lib/shogi/notation";
import type { JKFData, JKFMove, JKFMoveMove } from "@/entities/kifu/model/jkf";
import type { ForkPointer } from "@/entities/kifu/model/cursor";

const GOTO_STEP_LIMIT = 10000;

/**
 * 棋譜の中の現在の位置と、その局面の盤。
 *
 * `goto` は、要求した位置に到達できない場合に、例外を発生させないで、途中の位置で停止する
 * 場合がある。到達したかどうかは `reachedCursor` で判定する。棋譜（`kifu`）は変更しない。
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

  /**
   * 選択した変化をたどった手順。添字が手数で、先頭の要素は開始局面である。
   *
   * @throws {Error} `forkPointers` が、存在しない変化を指す場合
   */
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

  /**
   * 1手進む。手順の最後の場合は、移動しないで `false` を返す。
   *
   * @throws {Error} 盤で再生できない手の場合。`tesuu` は1増えた状態になる
   */
  forward(): boolean {
    const next = this.moveFormatAt(this.tesuu + 1);
    if (!next) return false;
    this.tesuu += 1;
    if (next.move) doMove(this.shogi, next.move);
    return true;
  }

  /** 1手戻る。開始局面の場合は `false` を返す。戻った位置より後の変化の選択を破棄する */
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
   * `forkPointers` の変化を選択して、`tesuu` に移動する。`forkPointers` を省略した場合は、現在の
   * 手順の中で移動する。
   *
   * 手順の最後で停止した場合と、変化の番号が `forks` の要素の数以上で、選択を無視した場合は、例外を
   * 発生させない。後者では、`tesuu` が一致しても、別の手順の位置になる。
   *
   * 1回の移動は10,000手未満である。10,000手の場合は例外を発生させて、超える場合は途中で停止する。
   *
   * @throws {Error} 盤で再生できない手がある場合、`forkPointers` の `te` の手が手順にない場合、
   *   変化の番号が負の値または整数ではない値の場合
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
   * 次の手の変化を選択して、1手進む。変化の番号が `forks` の要素の数以上の場合は、移動しないで
   * `false` を返す。
   *
   * @throws {Error} 次の手がない場合、変化の番号が負の値または整数ではない値の場合、盤で
   *   再生できない手の場合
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

  /** `te <= tesuu` の、選択した変化を返す */
  getForkPointers(tesuu: number = this.tesuu): ForkPointer[] {
    return this.forkPointers.filter((p) => p.te <= tesuu);
  }

  /**
   * `tesuu` の位置の識別子を返す。引数を指定した場合は、現在の位置に関係なく、引数の手数を使用する
   */
  getTesuuPointer(tesuu: number = this.tesuu): string {
    return `${tesuu},${JSON.stringify(this.getForkPointers(tesuu))}`;
  }

  getComments(tesuu: number = this.tesuu): string[] {
    return this.moveFormatAt(tesuu)?.comments ?? [];
  }

  getMove(tesuu: number = this.tesuu): JKFMoveMove | undefined {
    return this.moveFormatAt(tesuu)?.move;
  }

  getMaxTesuu(): number {
    return this.currentStream.length - 1;
  }

  /** `tesuu` の手の表記を返す。0の場合は「開始局面」、手がない場合は空の文字列を返す */
  getReadableKifu(tesuu: number = this.tesuu): string {
    if (tesuu === 0) return "開始局面";
    const element = this.moveFormatAt(tesuu);
    return element ? moveToReadableKifu(element) : "";
  }
}

/**
 * `board` に `move` を適用する。`to` がない場合は、何も変更しない。
 *
 * @throws {Error} 盤で再生できない手の場合
 */
export function doMove(board: ShogiBoard, move: JKFMoveMove): void {
  if (!move.to) return;
  if (move.from) board.move(move.from.x, move.from.y, move.to.x, move.to.y, move.promote);
  else board.drop(move.to.x, move.to.y, move.piece, move.color);
}

/**
 * `board` を、`move` を適用する前の局面に戻す。`doMove` で `move` を適用した直後の盤を渡す。
 *
 * 移動できなくなる升に移動したために駒が成った手で、`move.promote` が真ではない場合は、元の升に、成った駒が残る。
 */
export function undoMove(board: ShogiBoard, move: JKFMoveMove): void {
  if (!move.to) return;
  if (move.from)
    board.unmove(move.from.x, move.from.y, move.to.x, move.to.y, move.promote, move.capture);
  else board.undrop(move.to.x, move.to.y);
}
