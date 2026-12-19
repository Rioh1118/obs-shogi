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

/**
 * 記録のダイアログで、押したキーについて欄の下に出す知らせと、主ボタンの状態。
 *
 * 正本は `docs/spec/features/keybindings.md` の「キーを記録するダイアログ」の知らせの表で、上の行から順に当てる
 */

/** 記録する先。「キーを変える」は変える前のキー（`from`）を持つ */
export type RecordingTarget =
  { mode: "add"; command: CommandId } | { mode: "change"; command: CommandId; from: KeySequence };

export type RecordingVerdict = {
  /** 欄の下に出す1つの知らせ。無ければ `null` */
  notice: string | null;
  /** 主ボタン。押せない・置き換える・変える（足す） */
  primary: "disabled" | "replace" | "commit";
};

const REPLACES = "置き換えると、そちらの割り当ては削除されます。";

/** 主語（「⌘Q は」）と理由をつなぐ。理由が英字で始まれば空白を挟む（「Win+E は OS のために…」） */
function subjectAndReason(subject: string, reason: string): string {
  return /^[A-Za-z0-9]/.test(reason) ? `${subject} ${reason}` : `${subject}${reason}`;
}

/** 主語と理由から「…ので割り当てられません。」の文を作る */
export function cannotAssignNotice(subject: string, reason: string): string {
  return `${subjectAndReason(subject, reason)}ので割り当てられません。`;
}

/** 割り当てられない理由を、記録の知らせの文にする（「⌘Q はアプリとウインドウのメニューが使うので割り当てられません。」） */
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

/** 文字の欄で使う、macOS の ⌃ と文字の組（U1-34）と、その働き */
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

/** 操作をレジストリの表の順に並べる */
function inRegistryOrder(bindings: readonly Keybinding[]): Keybinding[] {
  const order = Object.keys(COMMANDS);
  return [...bindings].sort((a, b) => order.indexOf(a.command) - order.indexOf(b.command));
}

/** 同じ受ける場所の重なり（知らせの表の「同じキーを持つ」「始まりが重なる」） */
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

/** 内側の場所の操作か「断る」固定のキーが、そのキーを先に受ける */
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

/** 外側の場所の操作が同じキーを持つ。この場所の中では、そのキーは外側に届かない */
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

/** 押したキーについての知らせと、主ボタンの状態 */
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
