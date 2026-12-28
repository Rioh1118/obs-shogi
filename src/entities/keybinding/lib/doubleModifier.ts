import type { DoubleModifier } from "@/entities/keybinding/lib/keySequence";

/** 1回目に修飾キーを離してから、2回目に離すまでの上限の時間（ミリ秒） */
export const DOUBLE_MODIFIER_WINDOW_MS = 300;

export type ModifierKeyEvent = {
  type: "keydown" | "keyup";
  key: string;
  repeat: boolean;
  modifiers: { ctrl: boolean; alt: boolean; shift: boolean; meta: boolean };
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
 * 修飾キーの2回押しを判定する。`keydown` と `keyup` を、発生した順に `feed` に渡す。修飾キーを
 * 2回目に離した場合だけ、`feed` がその修飾キーを返す。`timeStamp` の単位はミリ秒である。
 * `ignored` が真のイベントを渡すと、判定の途中の状態を破棄する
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
