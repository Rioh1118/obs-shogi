import type {
  KeybindingsFileRead,
  KeybindingsShapeProblem,
} from "@/entities/keybinding/api/keybindingsFile";
import { COMMANDS, type CommandId } from "@/entities/keybinding/model/commands";
import type { Keybinding } from "@/entities/keybinding/model/defaultKeybindings";
import { isRetiredCommand } from "@/entities/keybinding/model/retiredCommands";
import {
  keySequenceId,
  keySequencesOverlap,
  readKeySequence,
} from "@/entities/keybinding/lib/keySequence";
import { refusalOf, refusalText } from "@/entities/keybinding/lib/unassignable";
import type { Platform } from "@/shared/lib/platform";

type UnusedEntry = { entry: number; reason: string };

export type KeybindingsFileState =
  | { stage: "missing" }
  | {
      stage: "read";
      newerVersion: boolean;
      unused: UnusedEntry[];
      retiredCommands: number;
      unknownCommands: number;
    }
  | { stage: "invalidJson"; line: number; column: number }
  | { stage: "wrongShape"; problem: KeybindingsShapeProblem }
  | { stage: "unreadable" };

/**
 * 現在の割り当てと、割り当てのファイルの状態。`bindings` の、1つの操作のキーは、ファイルで追加した
 * キー（後の項目が前）、割り当ての初期値の順序である
 */
export type ResolvedKeybindings = {
  bindings: Keybinding[];
  file: KeybindingsFileState;
};

type Placed = { binding: Keybinding; entry: number | null };

type EntryReading = { ok: true; command: string; key: string } | { ok: false; reason: string };

export function readEntry(raw: unknown): EntryReading {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, reason: "件の形が違います" };
  }
  const entry = raw as Record<string, unknown>;
  for (const field of ["command", "key"] as const) {
    if (!(field in entry)) return { ok: false, reason: `${field} がありません` };
    if (typeof entry[field] !== "string") {
      return { ok: false, reason: `${field} が文字列ではありません` };
    }
  }
  return { ok: true, command: entry.command as string, key: entry.key as string };
}

export function isCommandId(id: string): id is CommandId {
  return Object.prototype.hasOwnProperty.call(COMMANDS, id);
}

class Assembly {
  private placed: Placed[];
  readonly unused = new Map<number, string>();
  retiredCommands = 0;
  unknownCommands = 0;

  private readonly newerVersion: boolean;

  constructor(defaults: readonly Keybinding[], newerVersion: boolean) {
    this.placed = defaults.map((binding) => ({ binding, entry: null }));
    this.newerVersion = newerVersion;
  }

  markUnused(entry: number, reason: string): void {
    if (!this.newerVersion) this.unused.set(entry, reason);
  }

  countMissingCommand(command: string): void {
    if (this.newerVersion) return;
    if (isRetiredCommand(command)) this.retiredCommands += 1;
    else this.unknownCommands += 1;
  }

  remove(command: CommandId, id: string): void {
    this.placed = this.placed.filter(
      (p) => !(p.binding.command === command && keySequenceId(p.binding.sequence) === id),
    );
  }

  add(binding: Keybinding, entry: number): void {
    const id = keySequenceId(binding.sequence);
    const owns = this.placed.some(
      (p) => p.binding.command === binding.command && keySequenceId(p.binding.sequence) === id,
    );
    if (owns) return;

    const scope = COMMANDS[binding.command].scope;
    const overlapping = (p: Placed) =>
      COMMANDS[p.binding.command].scope === scope &&
      keySequencesOverlap(p.binding.sequence, binding.sequence);
    for (const p of this.placed.filter(overlapping)) {
      if (p.entry !== null) {
        this.markUnused(p.entry, `${entry}件目と重なるので、${entry}件目を使っています`);
      }
    }
    this.placed = [{ binding, entry }, ...this.placed.filter((p) => !overlapping(p))];
  }

  bindings(): Keybinding[] {
    return this.placed.map((p) => p.binding);
  }
}

function applyEntries(
  entries: readonly unknown[],
  newerVersion: boolean,
  defaults: readonly Keybinding[],
  platform: Platform,
): Assembly {
  const assembly = new Assembly(defaults, newerVersion);
  const markUnused = (entry: number, reason: string) => assembly.markUnused(entry, reason);

  entries.forEach((raw, index) => {
    const entry = index + 1;
    const read = readEntry(raw);
    if (!read.ok) return markUnused(entry, read.reason);

    const removes = read.command.startsWith("-");
    const command = removes ? read.command.slice(1) : read.command;
    if (!isCommandId(command)) return assembly.countMissingCommand(command);

    const key = readKeySequence(read.key, platform);
    if (!key.ok) {
      return markUnused(
        entry,
        key.problem.kind === "unknownName"
          ? `キーの名前「${key.problem.name}」を知りません`
          : `「${read.key}」はキーの書き方に合いません`,
      );
    }
    if (removes) return assembly.remove(command, keySequenceId(key.sequence));

    const refusal = refusalOf(key.sequence, COMMANDS[command].scope, platform);
    if (refusal) return markUnused(entry, refusalText(refusal));
    assembly.add({ command, sequence: key.sequence }, entry);
  });
  return assembly;
}

/**
 * 割り当ての初期値に、ファイルの項目を適用する。ファイルを読み取れない場合は、割り当ての初期値を
 * 返す
 */
export function resolveKeybindings(
  read: KeybindingsFileRead,
  defaults: readonly Keybinding[],
  platform: Platform,
): ResolvedKeybindings {
  switch (read.stage) {
    case "missing":
      return { bindings: [...defaults], file: { stage: "missing" } };
    case "invalidJson":
      return {
        bindings: [...defaults],
        file: { stage: "invalidJson", line: read.line, column: read.column },
      };
    case "wrongShape":
      return { bindings: [...defaults], file: { stage: "wrongShape", problem: read.problem } };
    case "unreadable":
      return { bindings: [...defaults], file: { stage: "unreadable" } };
    case "read": {
      const newerVersion = read.version > 1;
      const assembly = applyEntries(read.entries, newerVersion, defaults, platform);
      const unused = [...assembly.unused]
        .sort(([a], [b]) => a - b)
        .map(([entry, reason]) => ({ entry, reason }));
      return {
        bindings: assembly.bindings(),
        file: {
          stage: "read",
          newerVersion,
          unused,
          retiredCommands: assembly.retiredCommands,
          unknownCommands: assembly.unknownCommands,
        },
      };
    }
  }
}
