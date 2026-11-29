/**
 * 1回目の Shift を離してから、2回目を離すまでの上限（ミリ秒）。
 *
 * VS Code の2回押しの判定と同じ値。IntelliJ も 300ms を使う
 * （`research/file-search/keys-and-scanning.md` の K5-3・K1-13）。
 */
export const DOUBLE_SHIFT_WINDOW_MS = 300;

/** 判定に要るキーの出来事。`KeyboardEvent` から `keyEventOf` で作る */
export type ShiftKeyEvent = {
  type: "keydown" | "keyup";
  key: string;
  repeat: boolean;
  /** Shift 以外の修飾キーを押しているか */
  otherModifier: boolean;
  /** 日本語入力の変換中か、文字を打つ欄の中か。どちらも数えない */
  ignored: boolean;
  timeStamp: number;
};

type Phase =
  | { kind: "idle" }
  | { kind: "first-down" }
  | { kind: "first-up"; at: number }
  | { kind: "second-down"; firstUpAt: number };

/**
 * Shift を2回押したかを見る。押した・離したを順に `feed` へ渡し、2回目を離した瞬間だけ `true` を返す。
 *
 * 数えないもの（`research/file-search/keys-and-scanning.md` の K5-4、`web-standards.md` の W5-18〜W5-24）:
 *
 * - Shift を押している間に別のキーを押した（大文字を打った、Shift+矢印で選んだ）
 * - 押し続けたときの繰り返し（`repeat`）
 * - Shift と一緒に別の修飾キーを押している
 * - 日本語入力の変換中と、文字を打つ欄の中
 *
 * 時刻は `timeStamp` だけを見る。時計を自分で読まないので、テストで時刻を渡せる。
 */
export class DoubleShiftDetector {
  private phase: Phase = { kind: "idle" };

  reset(): void {
    this.phase = { kind: "idle" };
  }

  feed(e: ShiftKeyEvent): boolean {
    if (e.ignored || e.otherModifier) {
      this.reset();
      return false;
    }
    if (e.key !== "Shift") {
      // 離したキーは見ない。Shift を押す前に押していた文字のキーを離しても、2回押しは崩れない
      if (e.type === "keydown") this.reset();
      return false;
    }
    if (e.repeat) return false;

    const p = this.phase;
    if (e.type === "keydown") {
      this.phase =
        p.kind === "first-up" && e.timeStamp - p.at <= DOUBLE_SHIFT_WINDOW_MS
          ? { kind: "second-down", firstUpAt: p.at }
          : { kind: "first-down" };
      return false;
    }

    if (p.kind === "first-down") {
      this.phase = { kind: "first-up", at: e.timeStamp };
      return false;
    }
    if (p.kind === "second-down") {
      this.reset();
      return e.timeStamp - p.firstUpAt <= DOUBLE_SHIFT_WINDOW_MS;
    }
    this.reset();
    return false;
  }
}

/** 文字を打つ欄。ここで押した Shift は、大文字や記号を打つためのもの */
const EDITING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** `KeyboardEvent` を判定の入力にする */
export function keyEventOf(event: KeyboardEvent): ShiftKeyEvent {
  const target = event.target;
  const inEditor = target instanceof Element && target.closest(EDITING) !== null;
  return {
    type: event.type === "keyup" ? "keyup" : "keydown",
    key: event.key,
    repeat: event.repeat,
    otherModifier: event.ctrlKey || event.altKey || event.metaKey,
    // 変換中は `isComposing` のほか keyCode 229 も見る。ブラウザによって出来事の順が違う（W5-11・W5-13）
    ignored: event.isComposing || event.keyCode === 229 || inEditor,
    timeStamp: event.timeStamp,
  };
}
