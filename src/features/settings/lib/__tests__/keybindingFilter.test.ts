import { describe, expect, test } from "vitest";
import { defaultKeybindingsFor, keybindingList } from "@/entities/keybinding";
import { resolveKeybindings } from "@/entities/keybinding/lib/resolveKeybindings";
import {
  visibleKeybindings,
  type KeybindingSearch,
} from "@/features/settings/lib/keybindingFilter";

function shown(search: KeybindingSearch, entries: unknown[] = []) {
  const defaults = defaultKeybindingsFor("macos");
  const { bindings } = resolveKeybindings(
    { stage: "read", version: 1, entries },
    defaults,
    "macos",
  );
  const groups = keybindingList(bindings, defaults, "macos");
  const visible = visibleKeybindings(groups, search, false, "macos");
  return {
    names: visible.groups.flatMap((g) => g.rows.map((r) => r.name)),
    empty: visible.empty,
  };
}

function pressed(text: string): KeybindingSearch {
  const defaults = defaultKeybindingsFor("macos");
  const file = {
    stage: "read" as const,
    version: 1,
    entries: [
      { command: "-kifu.next", key: "right" },
      { command: "kifu.next", key: text },
    ],
  };
  const [binding] = resolveKeybindings(file, defaults, "macos").bindings.filter(
    (b) => b.command === "kifu.next",
  );
  return { kind: "key", recorded: { kind: "keys", sequence: binding.sequence } };
}

describe("キーで絞る", () => {
  test("押したキーで始まるキーを持つ行も残る（Space で Space F F）", () => {
    expect(
      shown(pressed("space"), [{ command: "fileSearch.open", key: "space f f" }]).names,
    ).toContain("棋譜検索を開く");
    expect(
      shown(pressed("space f"), [{ command: "analysis.toggle", key: "space" }]).names,
    ).not.toContain("検討を開始・中断する");
  });

  test("2回押しは同じ2回押しだけに当たる", () => {
    expect(shown(pressed("shift shift")).names).toEqual(["棋譜検索を開く"]);
  });

  test("文字のキーの画面の形にも当たる", () => {
    expect(shown({ kind: "text", text: "⌘," }).names).toContain("設定を開く");
  });
});

describe("当たらないときの文", () => {
  test("固定のキーだけの PageDown は、ふつうの文", () => {
    expect(shown(pressed("pagedown"))).toEqual({
      names: [],
      empty: "当たる操作がありません。検索する語かキーを変えてください。",
    });
  });

  test("棋譜検索の操作にだけ割り当てられない J は、ふつうの文", () => {
    expect(shown(pressed("shift+j")).empty).toBe(
      "当たる操作がありません。検索する語かキーを変えてください。",
    );
  });

  test("記録できない ⌘ の2回押しは、その理由", () => {
    const refused: KeybindingSearch = {
      kind: "key",
      recorded: {
        kind: "refused",
        subject: "⌘ の2回押しは",
        reason: "Siri に入力するのに OS が使う",
      },
    };
    expect(shown(refused)).toEqual({
      names: [],
      empty: "⌘ の2回押しは Siri に入力するのに OS が使うので割り当てられません。",
    });
  });
});
