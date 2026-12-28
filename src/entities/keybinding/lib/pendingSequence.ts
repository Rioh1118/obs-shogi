import type { KeybindingScope } from "@/entities/keybinding/model/commands";
import type { Keybinding } from "@/entities/keybinding/model/defaultKeybindings";
import type { KeyStroke } from "@/entities/keybinding/lib/keySequence";

/** 次のキーを待つ時間の上限（ミリ秒） */
export const SEQUENCE_TIMEOUT_MS = 5000;

/**
 * 連続して入力するキーの、次のキーを待っている状態。`typed` は入力した回数、`candidates` は入力した
 * キーで開始する割り当てである
 */
export type PendingSequence = {
  scope: KeybindingScope;
  typed: number;
  candidates: readonly Keybinding[];
};

/**
 * 次のキーを適用した結果。`miss` の場合は、待つ状態を終了して、そのキーを、待っていない場合と
 * 同じように処理する
 */
export type PendingStep =
  | { kind: "continue"; pending: PendingSequence }
  | { kind: "complete"; binding: Keybinding }
  | { kind: "miss" };

function strokesOf(binding: Keybinding): readonly KeyStroke[] {
  return binding.sequence.kind === "strokes" ? binding.sequence.strokes : [];
}

/**
 * 1回目のキーで開始する、2回以上の入力の割り当てがある場合に、次のキーを待つ状態を返す。ない場合は
 * `null` を返す
 */
export function startPending(
  bindings: readonly Keybinding[],
  scope: KeybindingScope,
  matches: (stroke: KeyStroke) => boolean,
): PendingSequence | null {
  const candidates = bindings.filter((binding) => {
    const strokes = strokesOf(binding);
    return strokes.length > 1 && matches(strokes[0]);
  });
  return candidates.length > 0 ? { scope, typed: 1, candidates } : null;
}

export function stepPending(
  pending: PendingSequence,
  matches: (stroke: KeyStroke) => boolean,
): PendingStep {
  const next = pending.candidates.filter((binding) => {
    const stroke = strokesOf(binding)[pending.typed];
    return stroke !== undefined && matches(stroke);
  });
  const complete = next.find((binding) => strokesOf(binding).length === pending.typed + 1);
  if (complete) return { kind: "complete", binding: complete };
  if (next.length === 0) return { kind: "miss" };
  return { kind: "continue", pending: { ...pending, typed: pending.typed + 1, candidates: next } };
}

export function typedStrokes(pending: PendingSequence): readonly KeyStroke[] {
  return strokesOf(pending.candidates[0]).slice(0, pending.typed);
}
