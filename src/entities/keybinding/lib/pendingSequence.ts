import type { KeybindingScope } from "@/entities/keybinding/model/commands";
import type { Keybinding } from "@/entities/keybinding/model/defaultKeybindings";
import type { KeyStroke } from "@/entities/keybinding/lib/keySequence";

/**
 * 続けて打つキーを待つ間の状態と、次の打鍵で何が起きるか。時刻は持たない（5秒の上限は `useKeybindingReceiver` がタイマーで見る）。
 *
 * 状態の表は `docs/spec/features/keybindings.md` の「状態」の「続けて打つキー」
 */

/** 続きを押さずにいたら待つのをやめるまで（ミリ秒） */
export const SEQUENCE_TIMEOUT_MS = 5000;

/** 続きを待つ間。`candidates` は、受ける場所の割り当てのうち、ここまでの打鍵が始まりに合うもの */
export type PendingSequence = {
  scope: KeybindingScope;
  /** ここまでに押した打鍵の数 */
  typed: number;
  candidates: readonly Keybinding[];
};

/** 次の打鍵で起きること */
export type PendingStep =
  /** まだ続きがある。待ち続ける */
  | { kind: "continue"; pending: PendingSequence }
  /** 割り当てに着いた。その操作をして待つのをやめる */
  | { kind: "complete"; binding: Keybinding }
  /** 続きに無い。待つのをやめ、そのキーを初めから受け直す（仕様の判断 K8） */
  | { kind: "miss" };

function strokesOf(binding: Keybinding): readonly KeyStroke[] {
  return binding.sequence.kind === "strokes" ? binding.sequence.strokes : [];
}

/**
 * 1打目で待ち始めるか。その受ける場所で、1打目が合う2打以上の割り当てがあれば待つ。無ければ `null`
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

/**
 * 待っている間の次の打鍵。着いた割り当てがあれば `complete`、続きがあれば `continue`、どちらも無ければ `miss`。
 * 同じ受ける場所の割り当ては重ならない（ファイルを読むときに外す）ので、着くものと続くものが両方あることは無い
 */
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

/** ここまでに押した打鍵。待つ間の表示に出す */
export function typedStrokes(pending: PendingSequence): readonly KeyStroke[] {
  return strokesOf(pending.candidates[0]).slice(0, pending.typed);
}
