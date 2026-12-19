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
import { FIXED_KEY_ROWS, fixedStroke } from "@/entities/keybinding/lib/fixedKeys";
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

/**
 * 設定の「キーの割り当て」タブの一覧。受ける場所ごとの操作の行と、最後の「固定のキー」の行。
 *
 * 並びと中身の正本は `docs/spec/features/keybindings.md` の「設定の画面」の「タブ」
 */

/** 押せない固定のキー。`menu` は macOS のメニューの項目が受けるキー（ウィンドウを最小化の ⌘M） */
type LockedKey = { label: string; stroke: KeyStroke; menu: boolean };

export type CommandRow = {
  command: CommandId;
  name: string;
  /** いまの割り当て。キーの並びの順 */
  keys: Keybinding[];
  locked: LockedKey[];
  changed: boolean;
};

export type ScopeGroup = { scope: KeybindingScope; name: string; rows: CommandRow[] };

export type FixedRow = {
  /** 「ドックのタブ列: タブを移す」 */
  name: string;
  keys: { label: string; stroke: KeyStroke }[];
  /** 1つのキーで出せない行の文（「文字と編集のキー」） */
  keysText: string | null;
};

export type KeybindingList = { groups: ScopeGroup[]; fixed: FixedRow[] };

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

/** 一覧を作る。操作はレジストリの表の順で、受ける場所はその場所の最初の操作の順 */
export function keybindingList(
  bindings: readonly Keybinding[],
  defaults: readonly Keybinding[],
  platform: Platform,
): KeybindingList {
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
  const fixed = FIXED_KEY_ROWS.map((row) => ({
    name: `${row.place}: ${row.action}`,
    keys: (row.keys ?? []).map((text) => {
      const stroke = fixedStroke(text);
      return { label: keyStrokeLabel(stroke, platform), stroke };
    }),
    keysText: row.keysText ?? null,
  }));
  return { groups, fixed };
}

/** 絞り込み。文字なら名前・場所・キーの画面の形に、キーなら同じキーか、そのキーで始まるキーに当てる */
export type KeybindingQuery =
  { kind: "text"; text: string } | { kind: "key"; sequence: KeySequence };

function includesText(haystack: readonly string[], text: string): boolean {
  const needle = text.trim().toLowerCase();
  return needle === "" || haystack.some((value) => value.toLowerCase().includes(needle));
}

/** `held` が `pressed` と同じか、`pressed` で始まるか（Space で Space F F も残る） */
function startsWith(held: KeySequence, pressed: KeySequence): boolean {
  if (held.kind === "double" || pressed.kind === "double") {
    return keySequenceId(held) === keySequenceId(pressed);
  }
  if (pressed.strokes.length > held.strokes.length) return false;
  return pressed.strokes.every((s, i) => keyStrokeId(s) === keyStrokeId(held.strokes[i]));
}

/** 1打の固定のキーが、押したキー（1打だけ）と同じか */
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

export function fixedRowMatches(row: FixedRow, query: KeybindingQuery): boolean {
  if (query.kind === "key") return row.keys.some((k) => sameStroke(k.stroke, query.sequence));
  return includesText(
    [row.name, ...row.keys.map((k) => k.label), ...(row.keysText ? [row.keysText] : [])],
    query.text,
  );
}

/**
 * 「キーで検索」で当たる行が無いときに、一覧の所に出す文。押したキーがどの操作にも割り当てられないなら、
 * 記録のダイアログと同じ理由の文。棋譜検索の操作にだけ割り当てられないキー（J）は、ほかの操作に割り当てられるので
 * ふつうの文にする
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
