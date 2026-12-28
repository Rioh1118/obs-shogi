import { COMMANDS, type CommandId } from "@/entities/keybinding/model/commands";
import type { Keybinding } from "@/entities/keybinding/model/defaultKeybindings";
import { isRetiredCommand } from "@/entities/keybinding/model/retiredCommands";
import {
  keySequenceId,
  keySequencesOverlap,
  readKeySequence,
  type KeySequence,
} from "@/entities/keybinding/lib/keySequence";
import { keySequenceText } from "@/entities/keybinding/lib/keyText";
import {
  isCommandId,
  readEntry,
  resolveKeybindings,
} from "@/entities/keybinding/lib/resolveKeybindings";
import { refusalOf } from "@/entities/keybinding/lib/unassignable";
import type { Platform } from "@/shared/lib/platform";

/**
 * 割り当ての1つの変更。
 * - `add`: キーを追加する。同じ割り当ての範囲で重なるキーは、相手の操作から削除する
 * - `change`: `from` を削除して、`to` を追加する
 * - `reset`: 1つの操作を初期値に戻す。初期値のキーを別の操作が保持している場合は、その操作から
 *   削除する
 * - `resetAll`: レジストリの全部の操作を初期値に戻す
 * - `removeRetired`: アプリから削除した操作の項目を、ファイルから削除する
 */
export type KeybindingsEditIntent =
  | { kind: "add"; command: CommandId; sequence: KeySequence }
  | { kind: "change"; command: CommandId; from: KeySequence; to: KeySequence }
  | { kind: "remove"; command: CommandId; sequence: KeySequence }
  | { kind: "reset"; command: CommandId }
  | { kind: "resetAll" }
  | { kind: "removeRetired" };

type EntriesEdit = { remove: number[]; append: { command: string; key: string }[] };

export type KeybindingsEditPlan = {
  edit: EntriesEdit;
  /** `reset` で、別の操作から削除したキー */
  takenBack: Keybinding[];
};

type Item = { raw: unknown; original: number | null };

type ReadableEntry = { command: CommandId; removes: boolean; id: string };

function readableEntry(raw: unknown, platform: Platform): ReadableEntry | null {
  const entry = readEntry(raw);
  if (!entry.ok) return null;
  const removes = entry.command.startsWith("-");
  const command = removes ? entry.command.slice(1) : entry.command;
  if (!isCommandId(command)) return null;
  const key = readKeySequence(entry.key, platform);
  if (!key.ok) return null;
  if (!removes && refusalOf(key.sequence, COMMANDS[command].scope, platform)) return null;
  return { command, removes, id: keySequenceId(key.sequence) };
}

class Draft {
  private items: Item[];
  private readonly defaults: readonly Keybinding[];
  private readonly platform: Platform;
  readonly takenBack: Keybinding[] = [];

  constructor(entries: readonly unknown[], defaults: readonly Keybinding[], platform: Platform) {
    this.items = entries.map((raw, original) => ({ raw, original }));
    this.defaults = defaults;
    this.platform = platform;
  }

  bindings(): Keybinding[] {
    const entries = this.items.map((item) => item.raw);
    return resolveKeybindings({ stage: "read", version: 1, entries }, this.defaults, this.platform)
      .bindings;
  }

  private holds(command: CommandId, id: string): boolean {
    return this.bindings().some((b) => b.command === command && keySequenceId(b.sequence) === id);
  }

  private dropEntries(drop: (entry: ReadableEntry) => boolean): void {
    this.items = this.items.filter((item) => {
      const entry = readableEntry(item.raw, this.platform);
      return entry === null || !drop(entry);
    });
  }

  private append(command: string, sequence: KeySequence): void {
    this.items.push({
      raw: { command, key: keySequenceText(sequence, this.platform) },
      original: null,
    });
  }

  remove(command: CommandId, sequence: KeySequence): void {
    const id = keySequenceId(sequence);
    this.dropEntries((e) => !e.removes && e.command === command && e.id === id);
    if (this.holds(command, id)) this.append(`-${command}`, sequence);
  }

  add(command: CommandId, sequence: KeySequence): void {
    const id = keySequenceId(sequence);
    if (this.holds(command, id)) return;
    for (const other of overlapping(this.bindings(), command, sequence)) {
      this.remove(other.command, other.sequence);
    }
    this.append(command, sequence);
  }

  reset(command: CommandId): void {
    this.dropEntries((e) => e.command === command);
    for (const own of this.defaults.filter((d) => d.command === command)) {
      if (this.holds(command, keySequenceId(own.sequence))) continue;
      for (const holder of overlapping(this.bindings(), command, own.sequence)) {
        this.remove(holder.command, holder.sequence);
        this.takenBack.push(holder);
      }
    }
  }

  resetAll(): void {
    this.dropEntries(() => true);
  }

  removeRetired(): void {
    this.items = this.items.filter((item) => {
      const entry = readEntry(item.raw);
      return !(entry.ok && isRetiredCommand(entry.command.replace(/^-/, "")));
    });
  }

  plan(entryCount: number): KeybindingsEditPlan {
    const kept = new Set(this.items.map((item) => item.original));
    const remove = Array.from({ length: entryCount }, (_, i) => i).filter((i) => !kept.has(i));
    const append = this.items
      .filter((item) => item.original === null)
      .map((item) => item.raw as { command: string; key: string });
    return { edit: { remove, append }, takenBack: this.takenBack };
  }
}

/**
 * `command` と同じ割り当ての範囲で、`sequence` と重なる割り当てを返す。`command` がすでに
 * 保持している同じキーは含まない
 */
export function overlapping(
  bindings: readonly Keybinding[],
  command: CommandId,
  sequence: KeySequence,
): Keybinding[] {
  const scope = COMMANDS[command].scope;
  const id = keySequenceId(sequence);
  return bindings.filter(
    (b) =>
      COMMANDS[b.command].scope === scope &&
      keySequencesOverlap(b.sequence, sequence) &&
      !(b.command === command && keySequenceId(b.sequence) === id),
  );
}

/**
 * ファイルの項目に `intent` を適用する変更を計画する。ファイルには書き込まない。`entries` は、
 * ファイルがない場合は空の配列を渡す。レジストリにない操作の項目と、読み取れない項目は残す
 */
export function planKeybindingsEdit(
  entries: readonly unknown[],
  intent: KeybindingsEditIntent,
  defaults: readonly Keybinding[],
  platform: Platform,
): KeybindingsEditPlan {
  const draft = new Draft(entries, defaults, platform);
  switch (intent.kind) {
    case "add":
      draft.add(intent.command, intent.sequence);
      break;
    case "change":
      draft.remove(intent.command, intent.from);
      draft.add(intent.command, intent.to);
      break;
    case "remove":
      draft.remove(intent.command, intent.sequence);
      break;
    case "reset":
      draft.reset(intent.command);
      break;
    case "resetAll":
      draft.resetAll();
      break;
    case "removeRetired":
      draft.removeRetired();
      break;
  }
  return draft.plan(entries.length);
}

/** キーの組が初期値と異なる操作を返す。キーの並びの順序の違いは無視する */
export function changedCommands(
  bindings: readonly Keybinding[],
  defaults: readonly Keybinding[],
): Set<CommandId> {
  const idsByCommand = (list: readonly Keybinding[]) => {
    const map = new Map<CommandId, Set<string>>();
    for (const b of list) {
      const ids = map.get(b.command) ?? new Set<string>();
      ids.add(keySequenceId(b.sequence));
      map.set(b.command, ids);
    }
    return map;
  };
  const now = idsByCommand(bindings);
  const initial = idsByCommand(defaults);
  const changed = new Set<CommandId>();
  for (const command of new Set([...now.keys(), ...initial.keys()])) {
    const a = now.get(command) ?? new Set<string>();
    const b = initial.get(command) ?? new Set<string>();
    if (a.size !== b.size || [...a].some((id) => !b.has(id))) changed.add(command);
  }
  return changed;
}
