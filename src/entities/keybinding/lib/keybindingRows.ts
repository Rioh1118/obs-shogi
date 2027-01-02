import {
  COMMANDS,
  SCOPE_NAMES,
  type CommandId,
  type KeybindingScope,
} from "@/entities/keybinding/model/commands";
import {
  DEFAULT_KEYBINDINGS,
  type Keybinding,
} from "@/entities/keybinding/model/defaultKeybindings";
import { changedCommands } from "@/entities/keybinding/lib/fileEdit";
import type { RecordedKeys } from "@/entities/keybinding/lib/keyRecorder";
import { keyLabel, keyStrokeLabel } from "@/entities/keybinding/lib/keyLabel";
import {
  keySequenceId,
  keyStrokeId,
  parseKeySequence,
  type KeySequence,
  type KeyStroke,
} from "@/entities/keybinding/lib/keySequence";
import { cannotAssignNotice, refusalNotice } from "@/entities/keybinding/lib/recordingVerdict";
import { fixedKeysOfCommand, refusalOf } from "@/entities/keybinding/lib/unassignable";
import type { Platform } from "@/shared/lib/platform";

type LockedKey = { label: string; stroke: KeyStroke; menu: boolean };

/**
 * 操作の行。`keys` は現在の割り当て、`locked` は変更できないキーである。`changed` は、割り当てが
 * 初期値と異なることを示す
 */
export type CommandRow = {
  command: CommandId;
  name: string;
  keys: Keybinding[];
  locked: LockedKey[];
  changed: boolean;
};

export type ScopeGroup = { scope: KeybindingScope; name: string; rows: CommandRow[] };

function lockedKeysOf(command: CommandId, platform: Platform) {
  const locked: LockedKey[] = fixedKeysOfCommand(command).map((stroke) => ({
    label: keyStrokeLabel(stroke, platform),
    stroke,
    menu: false,
  }));
  const menu = DEFAULT_KEYBINDINGS.find((row) => row.command === command)?.macosMenu;
  const sequence = platform === "macos" && menu ? parseKeySequence(menu, platform) : null;
  if (sequence?.kind === "strokes") {
    const [stroke] = sequence.strokes;
    locked.push({ label: keyStrokeLabel(stroke, platform), stroke, menu: true });
  }
  return locked;
}

export function keybindingList(
  bindings: readonly Keybinding[],
  defaults: readonly Keybinding[],
  platform: Platform,
): ScopeGroup[] {
  const changed = changedCommands(bindings, defaults);
  const groups: ScopeGroup[] = [];
  for (const command of Object.keys(COMMANDS) as CommandId[]) {
    const { scope, name } = COMMANDS[command];
    let group = groups.find((g) => g.scope === scope);
    if (!group) {
      group = { scope, name: SCOPE_NAMES[scope], rows: [] };
      groups.push(group);
    }
    group.rows.push({
      command,
      name,
      keys: bindings.filter((b) => b.command === command),
      locked: lockedKeysOf(command, platform),
      changed: changed.has(command),
    });
  }
  return groups;
}

/**
 * 一覧を絞り込む条件。`key` の場合は、押したキーと同じキーと、押したキーで開始するキーが一致する
 */
export type KeybindingQuery =
  { kind: "text"; text: string } | { kind: "key"; sequence: KeySequence };

function includesText(haystack: readonly string[], text: string): boolean {
  const needle = text.trim().toLowerCase();
  return needle === "" || haystack.some((value) => value.toLowerCase().includes(needle));
}

function startsWith(held: KeySequence, pressed: KeySequence): boolean {
  if (held.kind === "double" || pressed.kind === "double") {
    return keySequenceId(held) === keySequenceId(pressed);
  }
  if (pressed.strokes.length > held.strokes.length) return false;
  return pressed.strokes.every((s, i) => keyStrokeId(s) === keyStrokeId(held.strokes[i]));
}

function sameStroke(stroke: KeyStroke, pressed: KeySequence): boolean {
  return (
    pressed.kind === "strokes" &&
    pressed.strokes.length === 1 &&
    keyStrokeId(pressed.strokes[0]) === keyStrokeId(stroke)
  );
}

export function commandRowMatches(
  row: CommandRow,
  groupName: string,
  query: KeybindingQuery,
  platform: Platform,
): boolean {
  if (query.kind === "key") {
    return (
      row.keys.some((b) => startsWith(b.sequence, query.sequence)) ||
      row.locked.some((k) => sameStroke(k.stroke, query.sequence))
    );
  }
  const labels = row.keys.map((b) => keyLabel(b.sequence, platform));
  return includesText(
    [row.name, groupName, ...labels, ...row.locked.map((k) => k.label)],
    query.text,
  );
}

/**
 * 一致する行がない場合の文を返す。`recorded` が、どの操作にも割り当てられないキーの場合は、
 * 割り当てられない理由の文を返す
 */
export function noMatchText(recorded: RecordedKeys | null, platform: Platform): string {
  if (recorded?.kind === "refused") {
    return cannotAssignNotice(recorded.subject, recorded.reason);
  }
  if (recorded?.kind === "keys") {
    const refusal = refusalOf(recorded.sequence, "app", platform);
    if (refusal?.kind === "unassignable") return refusalNotice(refusal);
  }
  return "当たる操作がありません。検索する語かキーを変えてください。";
}
