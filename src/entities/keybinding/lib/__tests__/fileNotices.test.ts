import { describe, expect, test } from "vitest";
import { keybindingsFileNotices } from "@/entities/keybinding/lib/fileNotices";
import type { KeybindingsFileState } from "@/entities/keybinding/lib/resolveKeybindings";

/** ファイルの状態ごとの知らせ（仕様の「失敗の見せ方」の表） */

type ReadState = Extract<KeybindingsFileState, { stage: "read" }>;

const read = (patch: Partial<ReadState> = {}): ReadState => ({
  stage: "read",
  newerVersion: false,
  unused: [],
  unknownCommands: 0,
  ...patch,
});

/** 題と本文をつないだ、仕様の表の文 */
const sentences = (file: KeybindingsFileState) =>
  keybindingsFileNotices(file).map((n) => ({
    tier: n.tier,
    inBand: n.inBand,
    text: `${n.title}。${n.body}`,
  }));

describe("読めなかったとき（上の帯に出す）", () => {
  test("読めない（AC-K53）", () => {
    expect(sentences({ stage: "unreadable" })).toEqual([
      {
        tier: "danger",
        inBand: true,
        text: "キーの割り当てのファイルを読めず、初期値の割り当てで動いています。ファイルの権限を確認してください。",
      },
    ]);
  });

  test("JSON として読めない: 何行目の何文字目か（AC-K28）", () => {
    expect(sentences({ stage: "invalidJson", line: 7, column: 12 })).toEqual([
      {
        tier: "danger",
        inBand: true,
        text: "キーの割り当てのファイルの 7行目 12文字目が読めません。ファイルを直すまで、初期値の割り当てで動きます。",
      },
    ]);
  });

  test.each([
    ["notAnObject", "最上位の値がオブジェクトではありません"],
    ["keybindingsNotAnArray", "keybindings が配列ではありません"],
    ["versionNotAPositiveInteger", "version が1以上の整数ではありません"],
  ] as const)("形が違う: %s", (problem, said) => {
    expect(sentences({ stage: "wrongShape", problem })[0]).toEqual({
      tier: "danger",
      inBand: true,
      text: `キーの割り当てのファイルの形が違います（${said}）。ファイルを直すまで、初期値の割り当てで動きます。`,
    });
  });
});

describe("読めたとき", () => {
  test("無いときと、何も付かないときは出さない（AC-K25）", () => {
    expect(keybindingsFileNotices({ stage: "missing" })).toEqual([]);
    expect(keybindingsFileNotices(read())).toEqual([]);
  });

  test("一部の件が読めない: 件数と最初の件の理由を帯に出す（AC-K29 AC-K54）", () => {
    const notices = sentences(
      read({
        unused: [
          { entry: 3, reason: "キーの名前「spcae」を知りません" },
          { entry: 5, reason: "⌘Q は割り当てられないキーです" },
        ],
      }),
    );
    expect(notices).toEqual([
      {
        tier: "danger",
        inBand: true,
        text: "キーの割り当てのうち 2件を使っていません（3件目: キーの名前「spcae」を知りません）。ファイルのその件を直してください。",
      },
    ]);
  });

  test("知らない操作の件は info で、帯に出さない（AC-K30）。読めない件と並ぶときは表の順", () => {
    const notices = sentences(read({ unused: [{ entry: 1, reason: "x" }], unknownCommands: 2 }));
    expect(notices.map((n) => [n.tier, n.inBand])).toEqual([
      ["danger", true],
      ["info", false],
    ]);
    expect(notices[1].text).toBe(
      "この版の ObsShogi が知らない操作の割り当てが 2件あります。ファイルには残し、使いません。",
    );
  });

  test("新しい版は warning で帯に出さず、ほかの2つを付けない（AC-K31）", () => {
    expect(sentences(read({ newerVersion: true, unknownCommands: 1 }))).toEqual([
      {
        tier: "warning",
        inBand: false,
        text: "新しい版の ObsShogi が書いたファイルなので、この版では変更できません。アプリを更新すると変更できます。",
      },
    ]);
  });
});
