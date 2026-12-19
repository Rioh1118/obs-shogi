import type { DoubleModifier } from "@/entities/keybinding/lib/keySequence";

/**
 * 1回目の修飾キーを離してから、2回目を離すまでの上限（ミリ秒）。
 *
 * VS Code の2回押しの判定と同じ値。IntelliJ も 300ms を使う
 * （`research/file-search/keys-and-scanning.md` の K5-3・K1-13）。
 */
export const DOUBLE_MODIFIER_WINDOW_MS = 300;

/** 判定に要るキーの出来事。`KeyboardEvent` から `useKeybindingReceiver` が作る */
export type ModifierKeyEvent = {
  type: "keydown" | "keyup";
  key: string;
  repeat: boolean;
  modifiers: { ctrl: boolean; alt: boolean; shift: boolean; meta: boolean };
  /** 日本語入力の変換中か、文字の欄か付箋の中か。どちらも数えない */
  ignored: boolean;
  timeStamp: number;
};

const MODIFIER_OF_KEY: Record<string, DoubleModifier> = {
  Shift: "shift",
  Control: "ctrl",
  Alt: "alt",
};

type Phase =
  | { kind: "idle" }
  | { kind: "first-down"; modifier: DoubleModifier }
  | { kind: "first-up"; modifier: DoubleModifier; at: number }
  | { kind: "second-down"; modifier: DoubleModifier; firstUpAt: number };

function holdsOtherModifier(e: ModifierKeyEvent, modifier: DoubleModifier): boolean {
  const { ctrl, alt, shift, meta } = e.modifiers;
  return (
    meta ||
    (modifier !== "ctrl" && ctrl) ||
    (modifier !== "alt" && alt) ||
    (modifier !== "shift" && shift)
  );
}

/**
 * 修飾キーを2回押したかを見る。押した・離したを順に `feed` へ渡し、2回目を離した瞬間だけ、その修飾キーを返す。
 *
 * 数えないもの（`research/file-search/keys-and-scanning.md` の K5-4、`web-standards.md` の W5-18〜W5-24）:
 *
 * - 修飾キーを押している間か、2回の間に別のキーを押した（大文字を打った、Shift+矢印で選んだ）
 * - 押し続けたときの繰り返し（`repeat`）
 * - ほかの修飾キーも押している。⌘ は2回押しに数えない
 * - 日本語入力の変換中と、文字の欄の中
 *
 * 時刻は `timeStamp` だけを見る。時計を自分で読まないので、テストで時刻を渡せる。
 */
export class DoubleModifierDetector {
  private phase: Phase = { kind: "idle" };

  reset(): void {
    this.phase = { kind: "idle" };
  }

  feed(e: ModifierKeyEvent): DoubleModifier | null {
    if (e.ignored) {
      this.reset();
      return null;
    }
    const modifier = MODIFIER_OF_KEY[e.key];
    if (!modifier) {
      // 離したキーは見ない。修飾キーを押す前に押していた文字のキーを離しても、2回押しは崩れない
      if (e.type === "keydown") this.reset();
      return null;
    }
    if (holdsOtherModifier(e, modifier)) {
      this.reset();
      return null;
    }
    if (e.repeat) return null;

    const p = this.phase;
    const same = p.kind !== "idle" && p.modifier === modifier;
    if (e.type === "keydown") {
      this.phase =
        same && p.kind === "first-up" && e.timeStamp - p.at <= DOUBLE_MODIFIER_WINDOW_MS
          ? { kind: "second-down", modifier, firstUpAt: p.at }
          : { kind: "first-down", modifier };
      return null;
    }

    if (same && p.kind === "first-down") {
      this.phase = { kind: "first-up", modifier, at: e.timeStamp };
      return null;
    }
    this.reset();
    if (
      same &&
      p.kind === "second-down" &&
      e.timeStamp - p.firstUpAt <= DOUBLE_MODIFIER_WINDOW_MS
    ) {
      return modifier;
    }
    return null;
  }
}
