import { describe, expect, test } from "vitest";
import type { KeybindingScope } from "@/entities/keybinding/model/commands";
import { parseKeySequence } from "@/entities/keybinding/lib/keySequence";
import { refusalOf, refusalText } from "@/entities/keybinding/lib/unassignable";
import type { Platform } from "@/shared/lib/platform";

/** 割り当てられないキーと、場所ごとの「断る」固定のキー（仕様の「割り当てられないキー」「固定のキー」） */

function refusal(text: string, scope: KeybindingScope, platform: Platform = "macos") {
  const sequence = parseKeySequence(text, platform);
  if (!sequence) throw new Error(`${text} を読めない`);
  const found = refusalOf(sequence, scope, platform);
  return found && refusalText(found);
}

describe("全部の OS", () => {
  test("Esc、Tab、Shift+Tab は、どの場所でも割り当てられない", () => {
    expect(refusal("escape", "app")).toBe("Esc は割り当てられないキーです");
    expect(refusal("tab", "workspace")).toBe("Tab は割り当てられないキーです");
    expect(refusal("shift+tab", "app", "linux")).toBe("Shift+Tab は割り当てられないキーです");
  });

  test("日本語入力のキーの位置は割り当てられない", () => {
    expect(refusal("[Lang1]", "workspace")).toBe("Lang1 は割り当てられないキーです");
  });

  test("続けて打つキーは、どの打鍵でも割り当てられないキーを見る", () => {
    expect(refusal("mod+k escape", "workspace")).toBe("Esc は割り当てられないキーです");
  });

  test("割り当てられるキーは null", () => {
    expect(refusal("mod+g", "workspace")).toBeNull();
    expect(refusal("space f f", "workspace")).toBeNull();
    expect(refusal("shift shift", "workspace")).toBeNull();
  });
});

describe("OS ごと", () => {
  test("macOS の編集・アプリ・日本語入力のモードのキー", () => {
    expect(refusal("mod+q", "app")).toBe("⌘Q は割り当てられないキーです");
    expect(refusal("mod+shift+z", "workspace")).toBe("⇧⌘Z は割り当てられないキーです");
    // Shift と記号の組は、Shift を押したときの記号で出す（「画面に出す形」）
    expect(refusal("ctrl+shift+;", "workspace")).toBe("⌃: は割り当てられないキーです");
    // 同じキーでも、Windows では割り当てられる
    expect(refusal("ctrl+shift+j", "workspace", "windows")).toBeNull();
  });

  test("Windows と Linux の編集のキーと、Windows キーを含むキー", () => {
    expect(refusal("mod+c", "workspace", "windows")).toBe("Ctrl+C は割り当てられないキーです");
    expect(refusal("meta+e", "workspace", "windows")).toBe("Win+E は割り当てられないキーです");
    expect(refusal("meta+e", "workspace", "macos")).toBeNull();
  });

  test("Windows だけ、Linux だけのキー", () => {
    expect(refusal("alt+`", "workspace", "windows")).toBe("Alt+` は割り当てられないキーです");
    expect(refusal("alt+`", "workspace", "linux")).toBeNull();
    expect(refusal("alt+f7", "workspace", "linux")).toBe("Alt+F7 は割り当てられないキーです");
    expect(refusal("alt+f7", "workspace", "windows")).toBeNull();
  });
});

describe("棋譜検索の受けない条件5（判断 K32）", () => {
  test("修飾キーが無いか Shift だけのキー、修飾キーを足した移動と削除のキーは割り当てられない", () => {
    expect(refusal("j", "fileSearch")).toBe("J は棋譜検索では割り当てられないキーです");
    expect(refusal("shift+j", "fileSearch")).toBe("⇧J は棋譜検索では割り当てられないキーです");
    expect(refusal("alt+backspace", "fileSearch")).toBe(
      "⌥Backspace は棋譜検索では割り当てられないキーです",
    );
  });

  test("F キーと修飾キーを足した文字は割り当てられる。ほかの場所では J も割り当てられる", () => {
    expect(refusal("f2", "fileSearch")).toBeNull();
    expect(refusal("ctrl+j", "fileSearch")).toBeNull();
    expect(refusal("j", "positionSearch")).toBeNull();
  });

  test("2打目からは見ない（待つ間は useKeybindingReceiver が検索の欄より先に受ける）", () => {
    expect(refusal("ctrl+k j", "fileSearch")).toBeNull();
  });
});

describe("断る固定のキー", () => {
  test("その場所の固定のキーは、名前を出して断る。棋譜検索の固定のキーは条件5より先", () => {
    expect(refusal("down", "fileSearch")).toBe("↓ は「次の行へ」に固定されています");
    expect(refusal("pagedown", "fileSearch")).toBe("PageDown は「8行先」に固定されています");
    expect(refusal("enter", "positionSearch")).toBe("Enter は「開く」に固定されています");
    expect(refusal("up", "studyPositions")).toBe("↑ は「前の局面」に固定されています");
  });

  test("続けて打つキーは1打目で見る", () => {
    expect(refusal("down j", "positionSearch")).toBe("↓ は「次のヒットへ」に固定されています");
    expect(refusal("j down", "positionSearch")).toBeNull();
  });

  test("修飾キーを足せば固定のキーでない。外側の場所の操作には断らない", () => {
    expect(refusal("alt+down", "positionSearch")).toBeNull();
    expect(refusal("down", "app")).toBeNull();
    expect(refusal("pagedown", "app")).toBeNull();
  });
});
