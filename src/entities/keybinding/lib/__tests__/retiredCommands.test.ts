import { describe, expect, test, vi } from "vitest";
import { COMMANDS } from "@/entities/keybinding/model/commands";
import { defaultKeybindingsFor } from "@/entities/keybinding/model/defaultKeybindings";
import { planKeybindingsEdit } from "@/entities/keybinding/lib/fileEdit";
import { resolveKeybindings } from "@/entities/keybinding/lib/resolveKeybindings";

/**
 * アプリから消した操作の件（仕様の「ファイル」の「消した操作」）。読むときは知らない操作と分けて数え、
 * 「ファイルから削除」ではその件だけを消す。一覧はこの版では空なので、架空の ID を一覧に入れて見る
 */

const RETIRED = "oldScreen.open";

vi.mock(
  "@/entities/keybinding/model/retiredCommands",
  () =>
    ({
      isRetiredCommand: (id: string) => id === "oldScreen.open",
    }) satisfies typeof import("@/entities/keybinding/model/retiredCommands"),
);

const defaults = defaultKeybindingsFor("macos");

function resolve(entries: unknown[], version = 1) {
  return resolveKeybindings({ stage: "read", version, entries }, defaults, "macos");
}

describe("読む", () => {
  test("消した操作の件（`-` の件も）は、知らない操作と分けて数える。ほかの件は効く（AC-K69）", () => {
    const resolved = resolve([
      { command: RETIRED, key: "mod+g" },
      { command: `-${RETIRED}`, key: "h" },
      { command: "board.flipTwice", key: "mod+h" },
      { command: "kifu.create", key: "mod+g" },
    ]);
    expect(resolved.file).toEqual({
      stage: "read",
      newerVersion: false,
      unused: [],
      retiredCommands: 2,
      unknownCommands: 1,
    });
    expect(resolved.bindings).toContainEqual(expect.objectContaining({ command: "kifu.create" }));
  });

  test("新しい版のファイルでは数えない", () => {
    expect(resolve([{ command: RETIRED, key: "mod+g" }], 2).file).toMatchObject({
      retiredCommands: 0,
      unknownCommands: 0,
    });
  });
});

describe("ファイルから削除（AC-K70）", () => {
  test("消した操作の件だけを消し、ほかの件（知らない操作・読めない件・知らない欄）は残す", () => {
    const entries = [
      { command: "kifu.create", key: "mod+g" },
      { command: RETIRED, key: "mod+j", when: "x" },
      { command: "board.flipTwice", key: "mod+h" },
      { command: `-${RETIRED}`, key: "spcae" },
      { command: "kifu.next", key: "spcae" },
      "壊れた件",
    ];
    const plan = planKeybindingsEdit(entries, { kind: "removeRetired" }, defaults, "macos");
    expect(plan.edit).toEqual({ remove: [1, 3], append: [] });
  });

  test("消した操作の件が無ければ、何も書き換えない", () => {
    const plan = planKeybindingsEdit(
      [{ command: "kifu.create", key: "mod+g" }],
      { kind: "removeRetired" },
      defaults,
      "macos",
    );
    expect(plan.edit).toEqual({ remove: [], append: [] });
  });
});

describe("一覧", () => {
  test("消した操作の ID は、レジストリの操作と重ならない", async () => {
    const actual = await vi.importActual<
      typeof import("@/entities/keybinding/model/retiredCommands")
    >("@/entities/keybinding/model/retiredCommands");
    expect(Object.keys(COMMANDS).filter((id) => actual.isRetiredCommand(id))).toEqual([]);
  });
});
