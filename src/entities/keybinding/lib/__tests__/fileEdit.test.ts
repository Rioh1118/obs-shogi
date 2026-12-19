import { describe, expect, test } from "vitest";
import type { CommandId } from "@/entities/keybinding/model/commands";
import { defaultKeybindingsFor } from "@/entities/keybinding/model/defaultKeybindings";
import {
  changedCommands,
  overlapping,
  planKeybindingsEdit,
  type KeybindingsEditIntent,
} from "@/entities/keybinding/lib/fileEdit";
import { keyLabel } from "@/entities/keybinding/lib/keyLabel";
import { parseKeySequence, type KeySequence } from "@/entities/keybinding/lib/keySequence";
import { resolveKeybindings } from "@/entities/keybinding/lib/resolveKeybindings";

/**
 * タブでの変更をファイルの件の書き換えにする（仕様の「ファイル」の「書く」、判断 K28・K30）。
 * Rust と同じに当てた件を読み直し、割り当てとファイルの中身の両方を見る
 */

const defaults = defaultKeybindingsFor("macos");

function key(text: string): KeySequence {
  const sequence = parseKeySequence(text, "macos");
  if (!sequence) throw new Error(text);
  return sequence;
}

/** 書き換えを Rust と同じに当てた件と、その割り当て */
function apply(entries: unknown[], intent: KeybindingsEditIntent) {
  const plan = planKeybindingsEdit(entries, intent, defaults, "macos");
  const next = [...entries.filter((_, i) => !plan.edit.remove.includes(i)), ...plan.edit.append];
  const resolved = resolveKeybindings(
    { stage: "read", version: 1, entries: next },
    defaults,
    "macos",
  );
  const keysOf = (command: CommandId) =>
    resolved.bindings
      .filter((b) => b.command === command)
      .map((b) => keyLabel(b.sequence, "macos"));
  return { plan, entries: next, keysOf, file: resolved.file };
}

describe("キーを足す・外す・変える", () => {
  test("足す件は末尾に足し、並びの先頭に入る（AC-K40）", () => {
    const { entries, keysOf } = apply([], {
      kind: "add",
      command: "kifu.next",
      sequence: key("mod+g"),
    });
    expect(entries).toEqual([{ command: "kifu.next", key: "mod+g" }]);
    expect(keysOf("kifu.next")).toEqual(["⌘G", "→"]);
  });

  test("初期値のキーを外すと `-` の件を足す（AC-K48）", () => {
    const { entries, keysOf } = apply([], {
      kind: "remove",
      command: "fileSearch.open",
      sequence: key("shift shift"),
    });
    expect(entries).toEqual([{ command: "-fileSearch.open", key: "shift shift" }]);
    expect(keysOf("fileSearch.open")).toEqual(["⌘O"]);
  });

  test("ファイルで足したキーを外すと、その件を消す（`-` は足さない）", () => {
    const { plan, entries } = apply([{ command: "kifu.next", key: "MOD+G" }], {
      kind: "remove",
      command: "kifu.next",
      sequence: key("mod+g"),
    });
    expect(plan.edit.remove).toEqual([0]);
    expect(entries).toEqual([]);
  });

  test("Shift Shift を Space F F に変える（AC-K47。#774 の完了条件）", () => {
    const { entries, keysOf } = apply([], {
      kind: "change",
      command: "fileSearch.open",
      from: key("shift shift"),
      to: key("space f f"),
    });
    expect(entries).toEqual([
      { command: "-fileSearch.open", key: "shift shift" },
      { command: "fileSearch.open", key: "space f f" },
    ]);
    expect(keysOf("fileSearch.open")).toEqual(["Space F F", "⌘O"]);
  });

  test("同じ受ける場所の別の操作のキーを足すと、相手から外す（AC-K42）", () => {
    const { entries, keysOf, file } = apply([], {
      kind: "add",
      command: "kifu.next",
      sequence: key("end"),
    });
    expect(entries).toEqual([
      { command: "-kifu.end", key: "end" },
      { command: "kifu.next", key: "end" },
    ]);
    expect(keysOf("kifu.end")).toEqual([]);
    expect(keysOf("kifu.next")).toEqual(["End", "→"]);
    expect(file).toMatchObject({ unused: [] });
  });

  test("始まりの重なるキーも、相手から外す。相手がファイルの件ならその件を消す", () => {
    const { entries, keysOf } = apply([{ command: "fileSearch.open", key: "space f f" }], {
      kind: "add",
      command: "analysis.toggle",
      sequence: key("space"),
    });
    expect(entries).toEqual([{ command: "analysis.toggle", key: "space" }]);
    expect(keysOf("fileSearch.open")).toEqual(["Shift Shift", "⌘O"]);
  });

  test("知らない操作の件と読めない件は残す（AC-K59）", () => {
    const kept = [
      { command: "x.unknown", key: "a" },
      { command: "kifu.next", key: "spcae" },
      { command: "kifu.next", key: "mod+q" },
      { command: "kifu.start" },
    ];
    const { entries } = apply(kept, { kind: "add", command: "kifu.end", sequence: key("mod+e") });
    expect(entries).toEqual([...kept, { command: "kifu.end", key: "mod+e" }]);
  });
});

describe("初期値に戻す", () => {
  test("その操作の読めた件（足す件と `-` の件）を全部消す（AC-K45）", () => {
    const { plan, keysOf } = apply(
      [
        { command: "-fileSearch.open", key: "shift shift" },
        { command: "x.unknown", key: "a" },
        { command: "fileSearch.open", key: "space f f" },
        { command: "kifu.next", key: "mod+g" },
      ],
      { kind: "reset", command: "fileSearch.open" },
    );
    expect(plan.edit).toEqual({ remove: [0, 2], append: [] });
    expect(keysOf("fileSearch.open")).toEqual(["Shift Shift", "⌘O"]);
  });

  test("戻した初期値のキーを別の操作が持っていたら、そちらから外して知らせる（AC-K64）", () => {
    const replaced = apply([], { kind: "add", command: "kifu.next", sequence: key("end") }).entries;
    const { entries, keysOf, plan } = apply(replaced, { kind: "reset", command: "kifu.end" });
    expect(entries).toEqual([]);
    expect(keysOf("kifu.end")).toEqual(["End"]);
    expect(keysOf("kifu.next")).toEqual(["→"]);
    expect(plan.takenBack.map((b) => [b.command, keyLabel(b.sequence, "macos")])).toEqual([
      ["kifu.next", "End"],
    ]);
  });

  test("すべて戻すと、レジストリの操作の読めた件だけを消す（知らない操作の件と読めない件は残す）", () => {
    const { entries } = apply(
      [
        { command: "kifu.next", key: "mod+g" },
        { command: "x.unknown", key: "a" },
        { command: "-fileSearch.open", key: "shift shift" },
        { command: "kifu.next", key: "spcae" },
        { command: "kifu.next", key: "mod+q" },
      ],
      { kind: "resetAll" },
    );
    expect(entries).toEqual([
      { command: "x.unknown", key: "a" },
      { command: "kifu.next", key: "spcae" },
      { command: "kifu.next", key: "mod+q" },
    ]);
  });

  test("後の件と重なって使われていない件は、戻すときに消す（残すと戻した後に効き始め、初期値に戻らない）", () => {
    const shadowed = [
      { command: "kifu.next", key: "end" },
      { command: "kifu.end", key: "end" },
    ];
    expect(apply(shadowed, { kind: "resetAll" }).entries).toEqual([]);
    const row = apply(shadowed, { kind: "reset", command: "kifu.next" });
    expect(row.entries).toEqual([{ command: "kifu.end", key: "end" }]);
    expect(row.keysOf("kifu.next")).toEqual(["→"]);
  });
});

describe("変えた操作", () => {
  const changed = (entries: unknown[]) =>
    changedCommands(
      resolveKeybindings({ stage: "read", version: 1, entries }, defaults, "macos").bindings,
      defaults,
    );

  test("キーの組が初期値と違う操作だけ。外して足し直したキーは変えていない", () => {
    expect(changed([])).toEqual(new Set());
    expect(changed([{ command: "kifu.next", key: "mod+g" }])).toEqual(new Set(["kifu.next"]));
    expect(
      changed([
        { command: "-fileSearch.open", key: "shift shift" },
        { command: "fileSearch.open", key: "shift shift" },
      ]),
    ).toEqual(new Set());
    // 置き換えで取られた側も変えたに数える
    expect(changed([{ command: "kifu.next", key: "end" }])).toEqual(
      new Set(["kifu.next", "kifu.end"]),
    );
  });
});

describe("重なる割り当て", () => {
  test("同じ受ける場所だけを見て、その操作が持つ同じキーは除く", () => {
    const named = (command: CommandId, text: string) =>
      overlapping(defaults, command, key(text)).map((b) => b.command);
    expect(named("kifu.next", "end")).toEqual(["kifu.end"]);
    expect(named("kifu.next", "right")).toEqual([]);
    // 別の受ける場所（局面検索の J）は見ない
    expect(named("kifu.next", "j")).toEqual([]);
    // 始まりの重なり
    expect(named("settings.open", "mod+o mod+o")).toEqual(["fileSearch.open"]);
  });
});
