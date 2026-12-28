import {
  COMMANDS,
  innerScopes,
  outerScopes,
  SCOPE_NAMES,
  type CommandId,
} from "@/entities/keybinding/model/commands";
import type { Keybinding } from "@/entities/keybinding/model/defaultKeybindings";
import { overlapping } from "@/entities/keybinding/lib/fileEdit";
import { informingFixedKey } from "@/entities/keybinding/lib/fixedKeys";
import type { RecordedKeys } from "@/entities/keybinding/lib/keyRecorder";
import { keyLabel, keyStrokeLabel } from "@/entities/keybinding/lib/keyLabel";
import {
  keySequenceId,
  keySequencesOverlap,
  keyStrokeId,
  type KeySequence,
} from "@/entities/keybinding/lib/keySequence";
import {
  refusalOf,
  refusingFixedKeysIn,
  type KeyRefusal,
} from "@/entities/keybinding/lib/unassignable";
import type { Platform } from "@/shared/lib/platform";

/** キーを記録する対象。`change` の `from` は、変更の前のキーである */
export type RecordingTarget =
  { mode: "add"; command: CommandId } | { mode: "change"; command: CommandId; from: KeySequence };

export type RecordingVerdict = {
  notice: string | null;
  primary: "disabled" | "replace" | "commit";
};

const REPLACES = "置き換えると、そちらの割り当ては削除されます。";

function subjectAndReason(subject: string, reason: string): string {
  return /^[A-Za-z0-9]/.test(reason) ? `${subject} ${reason}` : `${subject}${reason}`;
}

export function cannotAssignNotice(subject: string, reason: string): string {
  return `${subjectAndReason(subject, reason)}ので割り当てられません。`;
}

export function refusalNotice(refusal: KeyRefusal): string {
  switch (refusal.kind) {
    case "unassignable":
      return cannotAssignNotice(`${refusal.key} は`, refusal.reason);
    case "unassignableInFileSearch":
      return `${refusal.key} は棋譜検索では検索の欄の文字か編集になるので割り当てられません。`;
    case "fixed":
      return `${refusal.key} は「${refusal.fixedTo}」に固定されています。`;
  }
}

const MAC_CONTROL_EDITING: Record<string, string> = {
  KeyA: "行の先頭へ",
  KeyE: "行の末尾へ",
  KeyF: "1文字右へ",
  KeyB: "1文字左へ",
  KeyP: "上の行へ",
  KeyN: "下の行へ",
  KeyH: "前の文字を削除",
  KeyD: "後ろの文字を削除",
  KeyK: "行の末尾まで削除",
  KeyY: "削除した文字を貼り付け",
  KeyO: "カーソルの後ろで改行",
  KeyT: "前後の文字を交換",
  KeyL: "カーソルの行を中央へ",
};

const others = (count: number) => (count > 1 ? `ほか ${count - 1}件` : "");

function inRegistryOrder(bindings: readonly Keybinding[]): Keybinding[] {
  const order = Object.keys(COMMANDS);
  return [...bindings].sort((a, b) => order.indexOf(a.command) - order.indexOf(b.command));
}

function overlapNotice(
  bindings: readonly Keybinding[],
  target: RecordingTarget,
  sequence: KeySequence,
  platform: Platform,
): string | null {
  const fromId = target.mode === "change" ? keySequenceId(target.from) : null;
  const rivals = inRegistryOrder(
    overlapping(bindings, target.command, sequence).filter(
      (b) => !(b.command === target.command && keySequenceId(b.sequence) === fromId),
    ),
  );
  const [first] = rivals;
  if (!first) return null;
  const id = keySequenceId(sequence);
  const pressed = keyLabel(sequence, platform);
  const name = COMMANDS[first.command].name;
  const same = rivals.find((b) => keySequenceId(b.sequence) === id);
  if (same) {
    return `「${COMMANDS[same.command].name}」${others(rivals.length)}も ${pressed} を使っています。${REPLACES}`;
  }
  const theirs = keyLabel(first.sequence, platform);
  const longer =
    first.sequence.kind === "strokes" &&
    sequence.kind === "strokes" &&
    first.sequence.strokes.length > sequence.strokes.length;
  return longer
    ? `「${name}」の ${theirs} ${others(rivals.length)}が ${pressed} で始まります。${REPLACES}`
    : `「${name}」の ${theirs} ${others(rivals.length)}が ${pressed} の始まりと重なります。${REPLACES}`;
}

function innerNotice(
  bindings: readonly Keybinding[],
  command: CommandId,
  sequence: KeySequence,
): string | null {
  const inner = innerScopes(COMMANDS[command].scope);
  const hits = inRegistryOrder(
    bindings.filter(
      (b) => inner.includes(COMMANDS[b.command].scope) && keySequencesOverlap(b.sequence, sequence),
    ),
  );
  const [first] = hits;
  if (first) {
    const place = SCOPE_NAMES[COMMANDS[first.command].scope];
    const name = COMMANDS[first.command].name;
    return hits.length > 1
      ? `${place}の「${name}」${others(hits.length)}が、その場所の中では優先されます。`
      : `${place}の中では「${name}」が優先されます。`;
  }
  if (sequence.kind !== "strokes") return null;
  const firstStroke = keyStrokeId(sequence.strokes[0]);
  for (const scope of inner) {
    const fixedTo = refusingFixedKeysIn(scope).get(firstStroke);
    if (fixedTo) return `${SCOPE_NAMES[scope]}の中では、固定のキーの「${fixedTo}」が優先されます。`;
  }
  return null;
}

function outerNotice(
  bindings: readonly Keybinding[],
  command: CommandId,
  sequence: KeySequence,
  platform: Platform,
): string | null {
  const scope = COMMANDS[command].scope;
  const outer = outerScopes(scope);
  const id = keySequenceId(sequence);
  const hit = inRegistryOrder(bindings).find(
    (b) => outer.includes(COMMANDS[b.command].scope) && keySequenceId(b.sequence) === id,
  );
  if (!hit) return null;
  return `${SCOPE_NAMES[scope]}では、「${COMMANDS[hit.command].name}」の ${keyLabel(sequence, platform)} が効かなくなります。`;
}

/**
 * 記録したキーを割り当てられるかどうかを判定する。`notice` は入力欄の下に表示する文で、ない場合は
 * `null` である。`primary` は実行のボタンの状態で、`replace` は、同じ範囲の別の操作からキーを
 * 削除することを示す
 */
export function recordingVerdict(
  recorded: RecordedKeys,
  target: RecordingTarget,
  bindings: readonly Keybinding[],
  platform: Platform,
): RecordingVerdict {
  const refuse = (notice: string): RecordingVerdict => ({ notice, primary: "disabled" });
  switch (recorded.kind) {
    case "none":
      return refuse("キーを押してください。3打まで続けて押せます。");
    case "lonelyModifier":
      return refuse("修飾キーだけのときは、2回続けて押してください。");
    case "refused":
      return refuse(cannotAssignNotice(recorded.subject, recorded.reason));
    case "keys":
      break;
  }
  const { sequence } = recorded;
  const { command } = target;
  const refusal = refusalOf(sequence, COMMANDS[command].scope, platform);
  if (refusal) return refuse(refusalNotice(refusal));

  const id = keySequenceId(sequence);
  if (bindings.some((b) => b.command === command && keySequenceId(b.sequence) === id)) {
    return refuse(`この操作は、もう ${keyLabel(sequence, platform)} を持っています。`);
  }

  const overlap = overlapNotice(bindings, target, sequence, platform);
  if (overlap) return { notice: overlap, primary: "replace" };

  const commit = (notice: string | null): RecordingVerdict => ({ notice, primary: "commit" });
  const inner = innerNotice(bindings, command, sequence);
  if (inner) return commit(inner);
  const outer = outerNotice(bindings, command, sequence, platform);
  if (outer) return commit(outer);
  if (sequence.kind !== "strokes") return commit(null);

  const [first] = sequence.strokes;
  const informing = informingFixedKey(first, COMMANDS[command].scope);
  if (informing) {
    return commit(
      `${informing.place}にフォーカスがあるときは、${keyStrokeLabel(first, platform)} は「${informing.action}」になります。`,
    );
  }
  const { ctrl, alt, shift, meta } = first.modifiers;
  const editing =
    platform === "macos" && ctrl && !alt && !shift && !meta && first.pressed.by === "code"
      ? MAC_CONTROL_EDITING[first.pressed.code]
      : undefined;
  if (editing) {
    const label = keyStrokeLabel(first, platform);
    return commit(
      `${label} は文字の欄でも使います（${editing}）。割り当てると、文字の欄の中でもこの操作になります。`,
    );
  }
  return commit(null);
}
