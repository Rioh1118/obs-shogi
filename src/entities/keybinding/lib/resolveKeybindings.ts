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

/**
 * 既定の割り当てに `keybindings.json` の件を当て、いまの割り当てとファイルの状態を作る。
 *
 * 読み方の正本は `docs/spec/features/keybindings.md` の「ファイル」の「読む」、状態の表は
 * `docs/state-transitions/keybindings-file.md`。ファイルを読めたかは Rust が決め、件の中身はここが読む
 */

/** 使わなかった件。`entry` は1から数えた件の番号 */
type UnusedEntry = { entry: number; reason: string };

/** ファイルの状態。読んだ結果（`stage`）と、読めたときに重なってよい4つの状態（新しい版・読めない件・消した操作・知らない操作） */
export type KeybindingsFileState =
  | { stage: "missing" }
  | {
      stage: "read";
      /** `version` が 1 より大きい。ほかの3つは数えない（新しい版の書き方かもしれないため） */
      newerVersion: boolean;
      /** 使わなかった件。件の番号の順 */
      unused: UnusedEntry[];
      /** 消した操作（`RETIRED_COMMANDS`）の件の数。`-` の件も数える */
      retiredCommands: number;
      /** 知らない操作の件の数。消した操作の件は入れない */
      unknownCommands: number;
    }
  | { stage: "invalidJson"; line: number; column: number }
  | { stage: "wrongShape"; problem: KeybindingsShapeProblem }
  | { stage: "unreadable" };

export type ResolvedKeybindings = {
  /** いまの割り当て。操作ごとに、ファイルで足したキー（後の件ほど前）、既定のキー（表の順）の並び */
  bindings: Keybinding[];
  file: KeybindingsFileState;
};

/** 割り当ての1つと、それを足した件（既定なら `null`） */
type Placed = { binding: Keybinding; entry: number | null };

/** 件を読んだもの。読めなければ知らせの理由 */
type EntryReading = { ok: true; command: string; key: string } | { ok: false; reason: string };

/** 件の形を読む。`command` と `key` の中身は見ない */
export function readEntry(raw: unknown): EntryReading {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, reason: "件の形が違います" };
  }
  const entry = raw as Record<string, unknown>;
  for (const field of ["command", "key"] as const) {
    // 知らせは字だけなので、欄の名前を ` で囲まない
    if (!(field in entry)) return { ok: false, reason: `${field} がありません` };
    if (typeof entry[field] !== "string") {
      return { ok: false, reason: `${field} が文字列ではありません` };
    }
  }
  return { ok: true, command: entry.command as string, key: entry.key as string };
}

/** レジストリの操作か。`hasOwnProperty` のような元から持つ名前を操作と読まない */
export function isCommandId(id: string): id is CommandId {
  return Object.prototype.hasOwnProperty.call(COMMANDS, id);
}

/** 件を当てる途中の状態 */
class Assembly {
  private placed: Placed[];
  readonly unused = new Map<number, string>();
  retiredCommands = 0;
  unknownCommands = 0;

  /** `newerVersion` なら、使わない件も知らない操作も数えない（新しい版の書き方かもしれないため） */
  private readonly newerVersion: boolean;

  constructor(defaults: readonly Keybinding[], newerVersion: boolean) {
    this.placed = defaults.map((binding) => ({ binding, entry: null }));
    this.newerVersion = newerVersion;
  }

  markUnused(entry: number, reason: string): void {
    if (!this.newerVersion) this.unused.set(entry, reason);
  }

  /** レジストリに無い操作の件を、消した操作か知らない操作かに分けて数える */
  countMissingCommand(command: string): void {
    if (this.newerVersion) return;
    if (isRetiredCommand(command)) this.retiredCommands += 1;
    else this.unknownCommands += 1;
  }

  /** `-` の件。それまでに当てた割り当てから、同じ操作の同じキーを消す */
  remove(command: CommandId, id: string): void {
    this.placed = this.placed.filter(
      (p) => !(p.binding.command === command && keySequenceId(p.binding.sequence) === id),
    );
  }

  /**
   * 足す件。同じ受ける場所で重なる割り当ては、既定なら黙って外し、前の件なら外して「使っていない」にする。
   * 同じ操作の同じキーなら何もしない
   */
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
    // 足したキーは、その操作の並びの先頭に入る（後の件ほど前）
    this.placed = [{ binding, entry }, ...this.placed.filter((p) => !overlapping(p))];
  }

  bindings(): Keybinding[] {
    // 操作ごとの並びを保ったまま並べる。操作どうしの順は照合に効かない
    return this.placed.map((p) => p.binding);
  }
}

/**
 * 件を上から順に当てる。新しい版のファイルでは、1の形で読めない件と知らない操作の件、
 * 割り当てられない件を数えずに飛ばす（新しい版の書き方かもしれないため）
 */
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
    // 外すのは、割り当てられないキーでも害が無い。当たるものが無ければ何もしない
    if (removes) return assembly.remove(command, keySequenceId(key.sequence));

    const refusal = refusalOf(key.sequence, COMMANDS[command].scope, platform);
    if (refusal) return markUnused(entry, refusalText(refusal));
    assembly.add({ command, sequence: key.sequence }, entry);
  });
  return assembly;
}

/** 読んだ結果から、いまの割り当てとファイルの状態を作る。読めたとき以外は既定で動く */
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
