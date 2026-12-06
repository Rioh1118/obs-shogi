import { describe, expect, test } from "vitest";
import { COMMANDS, type CommandId } from "../commands";
import { DEFAULT_KEYBINDINGS, defaultKeybindingsFor } from "../defaultKeybindings";
import {
  keySequenceId,
  parseKeySequence,
  type Platform,
} from "@/entities/keybinding/lib/keySequence";

/**
 * レジストリと既定の割り当ての表を突き合わせる。
 *
 * 片方にだけ足すと、型は通ったまま、押しても何も起きない操作か、手の無いキーが残る。
 * 仕様の md の表は読まない（正本の写しを2つ持たない）。
 */

const PLATFORMS: Platform[] = ["macos", "windows", "linux"];

describe("レジストリと既定の表", () => {
  test("どの操作も、既定の表にちょうど1行を持つ", () => {
    const rows = DEFAULT_KEYBINDINGS.map((row) => row.command);
    const missing = Object.keys(COMMANDS).filter((id) => !rows.includes(id as CommandId));
    const twice = rows.filter((id, i) => rows.indexOf(id) !== i);

    expect(missing, "既定の表に行の無い操作").toEqual([]);
    expect(twice, "既定の表に2行ある操作").toEqual([]);
  });

  test("既定の表の行は、どれもレジストリの操作を指す", () => {
    const unknown = DEFAULT_KEYBINDINGS.map((row) => row.command).filter((id) => !(id in COMMANDS));
    expect(unknown).toEqual([]);
  });

  test.each(PLATFORMS)("%s: 既定のキーは全部読める", (platform) => {
    const unreadable = DEFAULT_KEYBINDINGS.flatMap((row) =>
      row[platform].filter((text) => parseKeySequence(text, platform) === null),
    );
    expect(unreadable).toEqual([]);
  });

  test.each(PLATFORMS)("%s: 同じ受ける場所で、既定のキーどうしが重ならない", (platform) => {
    const seen = new Map<string, CommandId>();
    const overlaps: string[] = [];
    for (const { command, sequence } of defaultKeybindingsFor(platform)) {
      const key = `${COMMANDS[command].scope} ${keySequenceId(sequence)}`;
      const other = seen.get(key);
      if (other) overlaps.push(`${other} と ${command}（${key}）`);
      seen.set(key, command);
    }
    expect(overlaps).toEqual([]);
  });

  // 突き合わせが空振りしていないこと。レジストリが空でも上の4本は緑になる
  test("レジストリと既定の表を読めている", () => {
    expect(Object.keys(COMMANDS).length).toBeGreaterThanOrEqual(19);
    expect(defaultKeybindingsFor("macos").length).toBeGreaterThanOrEqual(19);
  });
});

describe("いまのキーを既定にする", () => {
  // 第1の刻みは新しいキーを足さない。値そのものを固定する（R-TSX-4）
  test("macOS だけが棋譜検索の ⌃N・⌃P を持つ", () => {
    const keysOf = (platform: Platform) =>
      DEFAULT_KEYBINDINGS.filter((row) => row.command.startsWith("fileSearch.select")).flatMap(
        (row) => row[platform],
      );
    expect(keysOf("macos")).toEqual(["ctrl+n", "ctrl+p"]);
    expect(keysOf("windows")).toEqual([]);
    expect(keysOf("linux")).toEqual([]);
  });
});
