import type { KeybindingScope } from "../model/commands";
import { keyStrokeLabel } from "./keyLabel";
import {
  keyStrokeId,
  parseKeySequence,
  type KeySequence,
  type KeyStroke,
  type Platform,
} from "./keySequence";
import { isImeCode, MOVE_AND_DELETE_KEYS } from "./refusal";

/**
 * 割り当てに使えないキー。ファイルに書いてあっても使わない（仕様の「割り当てられないキー」と、
 * 「固定のキー（部品の動き）」の「記録で」の列の「断る」）。記録のダイアログ（第4の刻み）も同じものを使う
 */
export type KeyRefusal =
  /** 割り当てられないキー（「⌘Q は割り当てられないキーです」） */
  | { kind: "unassignable"; key: string }
  /** 棋譜検索の操作にだけ当たる、割り当てられないキー（「J は棋譜検索では割り当てられないキーです」） */
  | { kind: "unassignableInFileSearch"; key: string }
  /** その受ける場所で、部品がいつも先に受ける固定のキー（「↓ は「次の行へ」に固定されています」） */
  | { kind: "fixed"; key: string; fixedTo: string };

/** OS ごとの、割り当てられないキーの表の行（ファイルに書く形）。上の行の理由が先に当たる */
const UNASSIGNABLE_BY_PLATFORM: Record<Platform, readonly string[]> = {
  macos: [
    // 編集のメニュー（V2-10）、アプリとウインドウのメニュー、日本語入力のモードの切り替え（U1-29）
    "meta+z",
    "shift+meta+z",
    "meta+x",
    "meta+c",
    "meta+v",
    "meta+a",
    "meta+q",
    "meta+h",
    "alt+meta+h",
    "meta+m",
    "ctrl+shift+j",
    "ctrl+shift+k",
    "ctrl+shift+l",
    "ctrl+shift+;",
    "ctrl+shift+'",
    "alt+shift+z",
    "alt+shift+x",
  ],
  // 文字の編集（U2-2）、ウィンドウの切り替えと閉じる（U2-3）、スタート・タスクマネージャー・日本語入力（U2-3、U2-11）
  windows: [
    "ctrl+z",
    "ctrl+y",
    "ctrl+shift+z",
    "ctrl+x",
    "ctrl+c",
    "ctrl+v",
    "ctrl+a",
    "ctrl+insert",
    "shift+insert",
    "shift+delete",
    "alt+tab",
    "alt+space",
    "alt+escape",
    "alt+f4",
    "ctrl+alt+delete",
    "ctrl+escape",
    "ctrl+shift+escape",
    "alt+`",
  ],
  // 文字の編集（U3-2、U4-4）、ウィンドウの切り替えと閉じる（U3-4）、GNOME のウィンドウの管理（U3-4、U3-11、U3-14）
  linux: [
    "ctrl+z",
    "ctrl+y",
    "ctrl+shift+z",
    "ctrl+x",
    "ctrl+c",
    "ctrl+v",
    "ctrl+a",
    "ctrl+insert",
    "shift+insert",
    "shift+delete",
    "alt+tab",
    "alt+space",
    "alt+escape",
    "alt+f4",
    "ctrl+alt+delete",
    "alt+f2",
    "alt+f5",
    "alt+f6",
    "alt+f7",
    "alt+f8",
    "alt+f10",
    "ctrl+alt+tab",
  ],
};

/** 全部の OS で、閉じるのとフォーカスの移動に使うキー */
const UNASSIGNABLE_EVERYWHERE = ["escape", "tab", "shift+tab"];

function strokeIds(texts: readonly string[], platform: Platform): Set<string> {
  return new Set(
    texts.map((text) => {
      const sequence = parseKeySequence(text, platform);
      if (sequence?.kind !== "strokes")
        throw new Error(`割り当てられないキー「${text}」を読めない`);
      return keyStrokeId(sequence.strokes[0]);
    }),
  );
}

const unassignableIds = {
  macos: strokeIds([...UNASSIGNABLE_EVERYWHERE, ...UNASSIGNABLE_BY_PLATFORM.macos], "macos"),
  windows: strokeIds([...UNASSIGNABLE_EVERYWHERE, ...UNASSIGNABLE_BY_PLATFORM.windows], "windows"),
  linux: strokeIds([...UNASSIGNABLE_EVERYWHERE, ...UNASSIGNABLE_BY_PLATFORM.linux], "linux"),
};

/**
 * 受ける場所ごとの、記録で「断る」固定のキー。その場所が効いている間、フォーカスがどこにあっても部品が先に受ける。
 * どれも修飾キーを押していないときだけ受ける（仕様の「固定のキー（部品の動き）」）
 */
const FIXED_KEYS: Partial<Record<KeybindingScope, Record<string, string>>> = {
  fileSearch: {
    down: "次の行へ",
    up: "前の行へ",
    pagedown: "8行先",
    pageup: "8行前",
    enter: "開く",
  },
  positionNavigation: {
    right: "選んでいる候補へ進む",
    left: "1手戻る",
    down: "候補を下へ",
    up: "候補を上へ",
    enter: "確定して閉じる",
  },
  positionSearch: { down: "次のヒットへ", up: "前のヒットへ", enter: "開く" },
  studyPositions: { down: "次の局面", up: "前の局面" },
};

/** その場所の固定のキーの、1打の文字列から名前へ */
function fixedKeysIn(scope: KeybindingScope): Map<string, string> {
  return new Map(
    Object.entries(FIXED_KEYS[scope] ?? {}).map(([text, name]) => {
      const sequence = parseKeySequence(text, "macos");
      if (sequence?.kind !== "strokes") throw new Error(`固定のキー「${text}」を読めない`);
      return [keyStrokeId(sequence.strokes[0]), name];
    }),
  );
}

function isUnmodifiedOrShift({ modifiers }: KeyStroke): boolean {
  return !modifiers.ctrl && !modifiers.alt && !modifiers.meta;
}

/**
 * 棋譜検索の受けない条件5に当たる1打（仕様の判断 K32）。棋譜検索のフォーカスは検索の欄にあるので、
 * 修飾キーが無いか Shift だけのキーは欄の文字に、修飾キーを足した移動と削除のキーは欄の編集になる。
 * F1〜F12 は文字を入れないので当たらない
 */
function typesInFileSearch(stroke: KeyStroke): boolean {
  const { pressed, modifiers } = stroke;
  if (pressed.by === "key" && /^F([1-9]|1[0-2])$/.test(pressed.key)) return false;
  if (isUnmodifiedOrShift(stroke)) return true;
  const modified = modifiers.ctrl || modifiers.alt || modifiers.meta;
  return modified && pressed.by === "key" && MOVE_AND_DELETE_KEYS.has(pressed.key);
}

function unassignableStroke(stroke: KeyStroke, platform: Platform): boolean {
  if (unassignableIds[platform].has(keyStrokeId(stroke))) return true;
  if (stroke.pressed.by === "code" && isImeCode(stroke.pressed.code)) return true;
  // Windows キーと Super キーは OS のために取ってある（U2-17、U3-6、U4-1）
  return platform !== "macos" && stroke.modifiers.meta;
}

/**
 * そのキーをその受ける場所の操作に割り当てられるか。割り当てられなければ理由、割り当てられれば `null`。
 *
 * 割り当てられないキーは、続けて打つキーのどの打鍵でも見る。固定のキーと棋譜検索の受けない条件5は1打目だけで見る
 * （2打目からは待っている間なので、`useKeybindingReceiver` が部品と検索の欄より先に受ける）。1つのキーが2つに当たるときは、仕様の表の上の行の理由を返す
 */
export function refusalOf(
  sequence: KeySequence,
  scope: KeybindingScope,
  platform: Platform,
): KeyRefusal | null {
  // 2回押しのうち書けるもの（Shift・Ctrl・Alt）は、どれも割り当てられる。⌘ の2回押しは書き方に無い
  if (sequence.kind === "double") return null;

  const fixed = fixedKeysIn(scope);
  for (const [i, stroke] of sequence.strokes.entries()) {
    const key = keyStrokeLabel(stroke, platform);
    if (unassignableStroke(stroke, platform)) return { kind: "unassignable", key };
    if (i > 0) continue;
    const fixedTo = fixed.get(keyStrokeId(stroke));
    if (fixedTo !== undefined) return { kind: "fixed", key, fixedTo };
    if (scope === "fileSearch" && typesInFileSearch(stroke)) {
      return { kind: "unassignableInFileSearch", key };
    }
  }
  return null;
}

/** 断る理由を、知らせに出す文にする（仕様の「ファイル」の読めない件の表） */
export function refusalText(refusal: KeyRefusal): string {
  switch (refusal.kind) {
    case "unassignable":
      return `${refusal.key} は割り当てられないキーです`;
    case "unassignableInFileSearch":
      return `${refusal.key} は棋譜検索では割り当てられないキーです`;
    case "fixed":
      return `${refusal.key} は「${refusal.fixedTo}」に固定されています`;
  }
}
