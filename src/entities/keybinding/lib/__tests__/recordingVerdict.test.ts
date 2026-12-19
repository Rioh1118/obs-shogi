import { describe, expect, test } from "vitest";
import type { CommandId } from "@/entities/keybinding/model/commands";
import { defaultKeybindingsFor } from "@/entities/keybinding/model/defaultKeybindings";
import type { RecordedKeys } from "@/entities/keybinding/lib/keyRecorder";
import { parseKeySequence } from "@/entities/keybinding/lib/keySequence";
import { recordingVerdict, type RecordingTarget } from "@/entities/keybinding/lib/recordingVerdict";
import { resolveKeybindings } from "@/entities/keybinding/lib/resolveKeybindings";
import type { Platform } from "@/shared/lib/platform";

/** 記録のダイアログの知らせの表を、上の行から順に（仕様の「キーを記録するダイアログ」、AC-K42・AC-K43・AC-K63・AC-K67） */

function keys(text: string, platform: Platform = "macos"): RecordedKeys {
  const sequence = parseKeySequence(text, platform);
  if (!sequence) throw new Error(text);
  return { kind: "keys", sequence };
}

function verdict(
  recorded: RecordedKeys | string,
  command: CommandId,
  {
    from,
    entries = [],
    platform = "macos" as Platform,
  }: { from?: string; entries?: unknown[]; platform?: Platform } = {},
) {
  const defaults = defaultKeybindingsFor(platform);
  const bindings = resolveKeybindings(
    { stage: "read", version: 1, entries },
    defaults,
    platform,
  ).bindings;
  const target: RecordingTarget = from
    ? { mode: "change", command, from: parseKeySequence(from, platform)! }
    : { mode: "add", command };
  const pressed = typeof recorded === "string" ? keys(recorded, platform) : recorded;
  return recordingVerdict(pressed, target, bindings, platform);
}

describe("押せない知らせ", () => {
  test("まだ何も無い・修飾キーを1回だけ・記録できない2回押し", () => {
    expect(verdict({ kind: "none" }, "kifu.next")).toEqual({
      notice: "キーを押してください。3打まで続けて押せます。",
      primary: "disabled",
    });
    expect(verdict({ kind: "lonelyModifier" }, "kifu.next")).toEqual({
      notice: "修飾キーだけのときは、2回続けて押してください。",
      primary: "disabled",
    });
    expect(
      verdict(
        { kind: "refused", subject: "⌘ の2回押しは", reason: "Siri に入力するのに OS が使う" },
        "kifu.next",
      ),
    ).toEqual({
      notice: "⌘ の2回押しは Siri に入力するのに OS が使うので割り当てられません。",
      primary: "disabled",
    });
  });

  test("割り当てられないキーは表の理由を出す（AC-K43）", () => {
    expect(verdict("mod+q", "analysis.toggle")).toEqual({
      notice: "⌘Q はアプリとウインドウのメニューが使うので割り当てられません。",
      primary: "disabled",
    });
    expect(verdict("meta+e", "kifu.next", { platform: "windows" }).notice).toBe(
      "Win+E は OS のために取ってあるので割り当てられません。",
    );
    expect(verdict("mod+c", "kifu.next", { platform: "windows" }).notice).toBe(
      "Ctrl+C は文字の編集に使うので割り当てられません。",
    );
  });

  test("棋譜検索の操作に、修飾キーの無いキーと、その場所で断る固定のキー（AC-K67）", () => {
    expect(verdict("j", "fileSearch.selectNext")).toEqual({
      notice: "J は棋譜検索では検索の欄の文字か編集になるので割り当てられません。",
      primary: "disabled",
    });
    expect(verdict("down", "fileSearch.selectPrevious", { from: "ctrl+p" })).toEqual({
      notice: "↓ は「次の行へ」に固定されています。",
      primary: "disabled",
    });
  });

  test("その操作がもう持つキー", () => {
    expect(verdict("right", "kifu.next")).toEqual({
      notice: "この操作は、もう → を持っています。",
      primary: "disabled",
    });
  });
});

describe("置き換える知らせ（AC-K42）", () => {
  test("同じ受ける場所の別の操作が、同じキーを持つ", () => {
    expect(verdict("end", "kifu.next", { from: "right" })).toEqual({
      notice: "「最後に進む」も End を使っています。置き換えると、そちらの割り当ては削除されます。",
      primary: "replace",
    });
  });

  test("始まりが重なる。相手が長いとき、こちらが長いとき、相手が2つ以上のとき", () => {
    const spaceFF = [{ command: "fileSearch.open", key: "space f f" }];
    expect(verdict("space", "analysis.toggle", { entries: spaceFF }).notice).toBe(
      "「棋譜検索を開く」の Space F F が Space で始まります。置き換えると、そちらの割り当ては削除されます。",
    );
    const space = [{ command: "analysis.toggle", key: "space" }];
    expect(verdict("space f f", "board.togglePov", { entries: space }).notice).toBe(
      "「検討を開始・中断する」の Space が Space F F の始まりと重なります。置き換えると、そちらの割り当ては削除されます。",
    );
    const two = [
      { command: "fileSearch.open", key: "space f f" },
      { command: "analysis.toggle", key: "space g" },
    ];
    expect(verdict("space", "board.togglePov", { entries: two }).notice).toBe(
      "「棋譜検索を開く」の Space F F ほか 1件が Space で始まります。置き換えると、そちらの割り当ては削除されます。",
    );
  });

  test("変える前のキーは、自分の重なりに数えない", () => {
    const own = [{ command: "fileSearch.open", key: "space f f" }];
    expect(verdict("space", "fileSearch.open", { entries: own, from: "space f f" }).primary).toBe(
      "commit",
    );
  });
});

describe("足せる知らせ", () => {
  test("内側の場所の操作が先に受ける（AC-K63）。2件以上ならほか N件", () => {
    expect(verdict("s", "window.zoom")).toEqual({
      notice: "課題局面の一覧の中では「その局面で局面検索を開く」が優先されます。",
      primary: "commit",
    });
    expect(verdict("j", "window.zoom").notice).toBe(
      "局面検索の「次のヒットへ」ほか 1件が、その場所の中では優先されます。",
    );
    const thirdJ = [{ command: "studyPositionSave.save", key: "j" }];
    expect(verdict("j", "window.zoom", { entries: thirdJ }).notice).toBe(
      "局面検索の「次のヒットへ」ほか 2件が、その場所の中では優先されます。",
    );
    expect(verdict("mod+enter", "studyPositionSave.open").notice).toBe(
      "コメントの付箋の中では「付箋を閉じる」が優先されます。",
    );
  });

  test("内側の場所の「断る」固定のキー（AC-K67）", () => {
    expect(verdict("pagedown", "window.zoom")).toEqual({
      notice: "棋譜検索の中では、固定のキーの「8行先」が優先されます。",
      primary: "commit",
    });
  });

  test("外側の場所の操作が同じキーを持つ", () => {
    expect(verdict("mod+shift+/", "positionSearch.open").notice).toBe(
      "作業画面では、「ガイドを開く」の ⌘? が効かなくなります。",
    );
  });

  test("その場所で「知らせる」固定のキー", () => {
    const removedLeft = [{ command: "-kifu.previous", key: "left" }];
    expect(verdict("left", "kifu.previous", { entries: removedLeft }).notice).toBe(
      "ドックのタブ列にフォーカスがあるときは、← は「タブを移す」になります。",
    );
    // 作業画面の操作には、設定のプリセットの表のキーを知らせない（アプリ全体だけ）
    expect(verdict("enter", "studyPositions.open").notice).toBeNull();
    expect(verdict("space", "window.zoom").notice).toBe(
      "設定のプリセットの表にフォーカスがあるときは、Space は「適用する」になります。",
    );
    // 課題局面の一覧と局面の保存の操作には、そのモーダルのタブと区切りボタンを知らせる
    expect(verdict("right", "studyPositions.next").notice).toBe(
      "課題局面の一覧の状態のタブにフォーカスがあるときは、→ は「タブを移す」になります。",
    );
    expect(verdict("down", "studyPositionSave.save").notice).toBe(
      "局面の保存の研究状態にフォーカスがあるときは、↓ は「隣を選ぶ」になります。",
    );
    // アプリ全体の操作には、作業画面の操作が内側として先に当たる
    expect(verdict("home", "window.zoom").notice).toBe(
      "作業画面の中では「最初に戻る」が優先されます。",
    );
  });

  test("macOS の ⌃ と文字の組で、文字の欄の編集に使うもの", () => {
    expect(verdict("ctrl+a", "board.togglePov")).toEqual({
      notice:
        "⌃A は文字の欄でも使います（行の先頭へ）。割り当てると、文字の欄の中でもこの操作になります。",
      primary: "commit",
    });
    // Windows と Linux の Ctrl は修飾の主なキー（mod）で、文字の欄の ⌃ の組ではない
    expect(verdict("ctrl+e", "board.togglePov", { platform: "windows" }).notice).toBeNull();
    expect(verdict("ctrl+a", "board.togglePov", { platform: "windows" }).notice).toBe(
      "Ctrl+A は文字の編集に使うので割り当てられません。",
    );
  });

  test("どれでもない", () => {
    expect(verdict("mod+g", "board.togglePov")).toEqual({ notice: null, primary: "commit" });
    expect(verdict("ctrl ctrl", "fileSearch.open")).toEqual({ notice: null, primary: "commit" });
  });
});
