import { describe, expect, test } from "vitest";
import type { KeybindingsFileRead } from "@/entities/keybinding/api/keybindingsFile";
import type { CommandId } from "@/entities/keybinding/model/commands";
import { defaultKeybindingsFor } from "@/entities/keybinding/model/defaultKeybindings";
import { keyLabel } from "@/entities/keybinding/lib/keyLabel";
import { resolveKeybindings } from "@/entities/keybinding/lib/resolveKeybindings";
import type { Platform } from "@/shared/lib/platform";

/**
 * 既定に `keybindings.json` の件を当てる（仕様の「ファイル」の「読む」、`docs/state-transitions/keybindings-file.md`）。
 * Rust は読めたかだけを決め、件の中身はここで読む
 */

function resolve(entries: unknown[], { version = 1, platform = "macos" as Platform } = {}) {
  return resolveKeybindings(
    { stage: "read", version, entries },
    defaultKeybindingsFor(platform),
    platform,
  );
}

/** その操作のキーの並びを、画面に出す形で */
function keysOf(
  resolved: ReturnType<typeof resolve>,
  command: CommandId,
  platform: Platform = "macos",
) {
  return resolved.bindings
    .filter((b) => b.command === command)
    .map((b) => keyLabel(b.sequence, platform));
}

const EXAMPLE = [
  { command: "fileSearch.open", key: "space f f" },
  { command: "-fileSearch.open", key: "shift shift" },
];

describe("読めたとき", () => {
  test("仕様の例の2件: 「棋譜検索を開く」は Space F F、⌘O の並びになる（AC-K26）", () => {
    const resolved = resolve(EXAMPLE);
    expect(keysOf(resolved, "fileSearch.open")).toEqual(["Space F F", "⌘O"]);
    expect(resolved.file).toEqual({
      stage: "read",
      newerVersion: false,
      unused: [],
      retiredCommands: 0,
      unknownCommands: 0,
    });
  });

  test("足したキーは並びの先頭に入り、後の件ほど前。既定は後ろに残る", () => {
    const resolved = resolve([
      { command: "kifu.previous", key: "alt+left" },
      { command: "kifu.previous", key: "mod+[" },
    ]);
    expect(keysOf(resolved, "kifu.previous")).toEqual(["⌘[", "⌥←", "←"]);
  });

  test("もう持つキーを足しても何もしない。`-` は前の件で足したキーも外す", () => {
    const resolved = resolve([
      { command: "kifu.previous", key: "left" },
      { command: "kifu.next", key: "mod+]" },
      { command: "-kifu.next", key: "mod+]" },
      { command: "-kifu.next", key: "right" },
    ]);
    expect(keysOf(resolved, "kifu.previous")).toEqual(["←"]);
    expect(keysOf(resolved, "kifu.next")).toEqual([]);
  });

  test("`-` で当たるものが無ければ何もしない。別の OS の既定を外す件はその OS でだけ効く", () => {
    const removeSidebar = [{ command: "-sidebar.toggle", key: "mod+ctrl+s" }];
    expect(keysOf(resolve(removeSidebar), "sidebar.toggle")).toEqual([]);
    expect(resolve(removeSidebar, { platform: "windows" }).file).toMatchObject({ unused: [] });
  });

  test("Ctrl と Alt の2回押しを足せる（AC-K55）", () => {
    const resolved = resolve([
      { command: "fileSearch.open", key: "ctrl ctrl" },
      { command: "fileSearch.open", key: "alt alt" },
    ]);
    expect(keysOf(resolved, "fileSearch.open")).toEqual([
      "Option Option",
      "Control Control",
      "Shift Shift",
      "⌘O",
    ]);
  });

  test("空の配列なら既定のまま", () => {
    const resolved = resolve([]);
    expect(resolved.bindings).toEqual(defaultKeybindingsFor("macos"));
  });
});

describe("重なり", () => {
  test("既定と重なる件は件が勝ち、相手の操作からキーを外す。知らせない", () => {
    const resolved = resolve([{ command: "kifu.next", key: "end" }]);
    expect(keysOf(resolved, "kifu.next")).toEqual(["End", "→"]);
    expect(keysOf(resolved, "kifu.end")).toEqual([]);
    expect(resolved.file).toMatchObject({ unused: [] });
  });

  test("始まりが重なる既定も外す", () => {
    const resolved = resolve([{ command: "kifu.create", key: "right n" }]);
    expect(keysOf(resolved, "kifu.next")).toEqual([]);
  });

  test("件どうしは後の件を使い、前の件を「使っていない」に数える（AC-K54）", () => {
    const resolved = resolve([
      { command: "kifu.create", key: "mod+g" },
      { command: "kifu.next", key: "right" },
      { command: "settings.open", key: "mod+g" },
    ]);
    expect(keysOf(resolved, "kifu.create")).toEqual(["⌘N"]);
    expect(keysOf(resolved, "settings.open")).toEqual(["⌘G", "⌘,"]);
    expect(resolved.file).toMatchObject({
      unused: [{ entry: 1, reason: "3件目と重なるので、3件目を使っています" }],
    });
  });

  test("別の受ける場所なら重ならない", () => {
    const resolved = resolve([{ command: "guide.open", key: "right" }]);
    expect(keysOf(resolved, "guide.open")).toEqual(["→", "⌘?"]);
    expect(keysOf(resolved, "kifu.next")).toEqual(["→"]);
  });
});

describe("使わない件と知らない操作", () => {
  test("知らないキーの名前の件だけを使わず、ほかの件は効く（AC-K29）", () => {
    const resolved = resolve([
      { command: "kifu.previous", key: "alt+left" },
      { command: "kifu.next", key: "spcae" },
      { command: "kifu.end", key: "mod+e" },
    ]);
    expect(keysOf(resolved, "kifu.previous")[0]).toBe("⌥←");
    expect(keysOf(resolved, "kifu.end")[0]).toBe("⌘E");
    expect(resolved.file).toMatchObject({
      unused: [{ entry: 2, reason: "キーの名前「spcae」を知りません" }],
    });
  });

  test.each([
    ["文字列でない", 3, "件の形が違います"],
    [{ key: "a" }, 1, "command がありません"],
    [{ command: "kifu.next" }, 1, "key がありません"],
    [{ command: "kifu.next", key: 1 }, 1, "key が文字列ではありません"],
    [{ command: "kifu.next", key: "ctrl++a" }, 1, "「ctrl++a」はキーの書き方に合いません"],
    [{ command: "app.quit", key: "mod+q" }, 1, "⌘Q は割り当てられないキーです"],
    [{ command: "fileSearch.selectNext", key: "j" }, 1, "J は棋譜検索では割り当てられないキーです"],
    [{ command: "fileSearch.selectNext", key: "down" }, 1, "↓ は「次の行へ」に固定されています"],
  ])("%j は「%s」", (entry, _count, reason) => {
    const resolved = resolve([entry]);
    expect(resolved.file).toMatchObject({ unused: [{ entry: 1, reason }] });
  });

  test("知らない操作の件は除いて数え、ほかの件は効く（AC-K30）", () => {
    const resolved = resolve([
      { command: "board.flipTwice", key: "mod+g" },
      { command: "-board.flipTwice", key: "mod+g" },
      { command: "kifu.create", key: "mod+g" },
    ]);
    expect(keysOf(resolved, "kifu.create")[0]).toBe("⌘G");
    expect(resolved.file).toMatchObject({ unused: [], unknownCommands: 2 });
  });

  test("`hasOwnProperty` のような、オブジェクトが元から持つ名前を操作として読まない", () => {
    expect(resolve([{ command: "toString", key: "mod+g" }]).file).toMatchObject({
      unknownCommands: 1,
    });
  });

  test("使わなかった件は件の番号の順に並ぶ", () => {
    const resolved = resolve([
      { command: "kifu.create", key: "mod+g" },
      { command: "kifu.next", key: "spcae" },
      { command: "settings.open", key: "mod+g" },
    ]);
    expect(resolved.file).toMatchObject({ unused: [{ entry: 1 }, { entry: 2 }] });
  });
});

describe("新しい版（AC-K31）", () => {
  test("1の形で読めた件だけを当て、読めない件と知らない操作を数えない", () => {
    const resolved = resolve(
      [
        { command: "kifu.create", key: "mod+g" },
        { command: "kifu.next", key: "spcae" },
        { command: "board.flipTwice", key: "mod+h" },
        { command: "app.quit", key: "mod+q" },
        { command: "settings.open", key: "mod+g" },
      ],
      { version: 2 },
    );
    expect(keysOf(resolved, "settings.open")[0]).toBe("⌘G");
    expect(resolved.file).toEqual({
      stage: "read",
      newerVersion: true,
      unused: [],
      retiredCommands: 0,
      unknownCommands: 0,
    });
  });
});

describe("読めなかったとき", () => {
  test.each<KeybindingsFileRead>([
    { stage: "missing" },
    { stage: "invalidJson", line: 7, column: 12 },
    { stage: "wrongShape", problem: "keybindingsNotAnArray" },
    { stage: "unreadable", reason: "Permission denied" },
  ])("$stage は既定で動く（AC-K25 AC-K28 AC-K53）", (read) => {
    const resolved = resolveKeybindings(read, defaultKeybindingsFor("macos"), "macos");
    expect(resolved.bindings).toEqual(defaultKeybindingsFor("macos"));
    expect(resolved.file.stage).toBe(read.stage);
  });
});
