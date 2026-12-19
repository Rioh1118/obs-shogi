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
 * 設定のタブでの1つの変更と「ファイルから削除」を、ファイルの件の書き換え（消す件の番号と、末尾に足す件）にする。
 *
 * 書き方の正本は `docs/spec/features/keybindings.md` の「ファイル」の「書く」。消すのは「読めた件」だけで、
 * 知らない操作の件と読めない件（形が違う・キーを読めない・割り当てられない）は残す（判断 K28）。
 * 後の件と重なって使われていない件は、書くときは読めた件に数える（戻した後に効き始めないため）。
 * 「ファイルから削除」だけは例外で、消した操作の件を、キーを読まずに消す（`Draft.removeRetired`）
 */

/** タブでの変更と「ファイルから削除」 */
export type KeybindingsEditIntent =
  /** キーを足す。同じ受ける場所で重なるキーは、相手から外す（置き換える） */
  | { kind: "add"; command: CommandId; sequence: KeySequence }
  /** キーを変える。`from` を外してから `to` を足す */
  | { kind: "change"; command: CommandId; from: KeySequence; to: KeySequence }
  /** キーを外す */
  | { kind: "remove"; command: CommandId; sequence: KeySequence }
  /** その操作を初期値に戻す。戻したキーを別の操作が持っていたら、そちらから外す（判断 K30） */
  | { kind: "reset"; command: CommandId }
  /** レジストリの操作を全部、初期値に戻す */
  | { kind: "resetAll" }
  /** 消した操作（`RETIRED_COMMANDS`）の件を全部消す。上の帯とタブの「ファイルから削除」 */
  | { kind: "removeRetired" };

/** 書き換え。`remove` は元の件の番号（0 から）、`append` は末尾に足す件 */
type EntriesEdit = { remove: number[]; append: { command: string; key: string }[] };

export type KeybindingsEditPlan = {
  edit: EntriesEdit;
  /** 「初期値に戻す」で、別の操作から外したキー（通知に出す） */
  takenBack: Keybinding[];
};

/** 書き換えの途中の件。`original` は元の番号で、足した件は `null` */
type Item = { raw: unknown; original: number | null };

/** 読めた件。`removes` は `-` の件 */
type ReadableEntry = { command: CommandId; removes: boolean; id: string };

function readableEntry(raw: unknown, platform: Platform): ReadableEntry | null {
  const entry = readEntry(raw);
  if (!entry.ok) return null;
  const removes = entry.command.startsWith("-");
  const command = removes ? entry.command.slice(1) : entry.command;
  if (!isCommandId(command)) return null;
  const key = readKeySequence(entry.key, platform);
  if (!key.ok) return null;
  // 割り当てられないキーの足す件は使われない（読めない件）ので残す。`-` の件は形だけを見る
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

  /** 読めた件のうち `drop` に当たるものを消す */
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

  /** 外す。そのキーを足した件があれば消し、それでも持っていれば（初期値のキー）`-` の件を足す */
  remove(command: CommandId, sequence: KeySequence): void {
    const id = keySequenceId(sequence);
    this.dropEntries((e) => !e.removes && e.command === command && e.id === id);
    if (this.holds(command, id)) this.append(`-${command}`, sequence);
  }

  /** 足す。同じ受ける場所で重なるキーは、相手（自分のほかのキーも）から先に外す */
  add(command: CommandId, sequence: KeySequence): void {
    const id = keySequenceId(sequence);
    if (this.holds(command, id)) return;
    for (const other of overlapping(this.bindings(), command, sequence)) {
      this.remove(other.command, other.sequence);
    }
    this.append(command, sequence);
  }

  /** その操作の読めた件を全部消し、戻らない初期値のキーは、持っている操作から外して取り返す */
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

  /** 消した操作の件（足す件と `-` の件）を消す。キーは読まない（読めないキーの件も消す） */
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
 * 同じ受ける場所で、そのキーと重なる（同じか、始まりが重なる）割り当て。その操作がもう持つ同じキーは除く。
 * 押したキーの知らせ（記録のダイアログ）と、置き換えるときに外す相手は、どちらもこれで数える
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

/** 読めたファイルの件に、変更を当てる書き換えを作る。ファイルが無ければ `entries` は空 */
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

/**
 * 利用者が変えた操作。いまのキーの組が初期値の組と違う操作（並びの順は見ない）。
 * ファイルに件があっても、組が同じなら変えていない（仕様の「初期値に戻す」の「変えた」）
 */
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
