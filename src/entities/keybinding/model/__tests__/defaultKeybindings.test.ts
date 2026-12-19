import { describe, expect, test } from "vitest";
import { COMMANDS, type CommandId } from "@/entities/keybinding/model/commands";
import {
  DEFAULT_KEYBINDINGS,
  defaultKeybindingsFor,
} from "@/entities/keybinding/model/defaultKeybindings";
import { keySequenceId, parseKeySequence } from "@/entities/keybinding/lib/keySequence";
import type { Platform } from "@/shared/lib/platform";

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

  test("メニューのキーは macOS で読め、ページの既定のキーと重ならない", () => {
    const rows = DEFAULT_KEYBINDINGS.filter((row) => row.macosMenu !== undefined);
    const unreadable = rows.filter((row) => parseKeySequence(row.macosMenu!, "macos") === null);
    const alsoReceived = rows.filter((row) => row.macos.includes(row.macosMenu!));

    expect(rows.map((row) => row.command)).toEqual(["window.minimize", "app.quit"]);
    expect(unreadable).toEqual([]);
    expect(alsoReceived, "メニューが受けるキーをページも受けている").toEqual([]);
  });

  // 突き合わせが空振りしていないこと。レジストリが空でも上の4本は緑になる
  test("レジストリと既定の表を読めている", () => {
    expect(Object.keys(COMMANDS).length).toBeGreaterThanOrEqual(32);
    expect(defaultKeybindingsFor("macos").length).toBeGreaterThanOrEqual(23);
  });
});

describe("アプリ全体と作業画面の既定のキー（第2の刻み）", () => {
  const keysOf = (command: CommandId) =>
    DEFAULT_KEYBINDINGS.find((row) => row.command === command)!;

  // 仕様の表の値そのものを固定する（R-TSX-4）。OS の指針から外れると、利用者の慣れたキーで動かない
  test.each([
    ["guide.open", ["mod+shift+/"], ["f1"], ["f1"]],
    ["app.quit", [], [], ["mod+q"]],
    [
      "fileSearch.open",
      ["shift shift", "mod+o"],
      ["shift shift", "mod+o"],
      ["shift shift", "mod+o"],
    ],
    ["kifu.create", ["mod+n"], ["mod+n"], ["mod+n"]],
    ["settings.open", ["mod+,"], ["mod+,"], ["mod+,"]],
    ["sidebar.toggle", ["mod+ctrl+s"], [], []],
    ["board.togglePov", ["mod+t"], ["mod+t"], ["mod+t"]],
    ["analysis.toggle", ["mod+r"], ["mod+r"], ["mod+r"]],
  ] as const)("%s", (command, macos, windows, linux) => {
    const row = keysOf(command);
    expect([row.macos, row.windows, row.linux]).toEqual([macos, windows, linux]);
  });

  test.each([
    "window.zoom",
    "window.close",
    "studyPositions.open",
    "mateSearch.toggle",
    "positionSearch.open",
    "studyPositionSave.open",
  ] as const)("%s は既定のキーを持たない", (command) => {
    const row = keysOf(command);
    expect([...row.macos, ...row.windows, ...row.linux]).toEqual([]);
  });

  // 判断 K14・K21。⌘W は確認なしでウィンドウを閉じ、⌘F ⌘S は当たる操作が無い
  test.each(PLATFORMS)("%s: 閉じる・探す・保存の標準のキーを割り当てない", (platform) => {
    const taken = defaultKeybindingsFor(platform)
      .map(({ sequence }) => keySequenceId(sequence))
      .filter((id) =>
        ["w", "f", "s"].some((k) => id === keySequenceId(parseKeySequence(`mod+${k}`, platform)!)),
      );
    expect(taken).toEqual([]);
  });

  // 内側の場所が同じキーを持つと、その場所が効いている間はアプリ全体の操作が起きない（判断 K25）
  test.each(PLATFORMS)(
    "%s: アプリ全体の既定のキーを、ほかの場所の既定のキーが隠さない",
    (platform) => {
      const bindings = defaultKeybindingsFor(platform);
      const appKeys = new Set(
        bindings
          .filter((b) => COMMANDS[b.command].scope === "app")
          .map((b) => keySequenceId(b.sequence)),
      );
      const hiding = bindings
        .filter(
          (b) => COMMANDS[b.command].scope !== "app" && appKeys.has(keySequenceId(b.sequence)),
        )
        .map((b) => b.command);
      expect(hiding).toEqual([]);
    },
  );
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
