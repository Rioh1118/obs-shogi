import {
  COMMANDS,
  type CommandId,
  type KeybindingScope,
} from "@/entities/keybinding/model/commands";
import { fixedStroke } from "@/entities/keybinding/lib/fixedKeys";
import { keyStrokeLabel } from "@/entities/keybinding/lib/keyLabel";
import {
  keyStrokeId,
  parseKeySequence,
  type KeySequence,
  type KeyStroke,
} from "@/entities/keybinding/lib/keySequence";
import { isImeCode, MOVE_AND_DELETE_KEYS } from "@/entities/keybinding/lib/refusal";
import type { Platform } from "@/shared/lib/platform";

/**
 * 割り当てに使えないキー。ファイルに書いてあっても使わない（仕様の「割り当てられないキー」と、
 * 「固定のキー（部品の動き）」の「記録で」の列の「断る」）。記録のダイアログも同じものを使う
 */
export type KeyRefusal =
  /** 割り当てられないキー（「⌘Q は割り当てられないキーです」）。`reason` は表の理由（「アプリとウインドウのメニューが使う」） */
  | { kind: "unassignable"; key: string; reason: string }
  /** 棋譜検索の操作にだけ当たる、割り当てられないキー（「J は棋譜検索では割り当てられないキーです」） */
  | { kind: "unassignableInFileSearch"; key: string }
  /** その受ける場所で、部品がいつも先に受ける固定のキー（「↓ は「次の行へ」に固定されています」） */
  | { kind: "fixed"; key: string; fixedTo: string };

/** 割り当てられないキーの表の1行（ファイルに書く形）。上の行の理由が先に当たる */
type UnassignableRow = { keys: readonly string[]; reason: string };

/** 全部の OS で、閉じるのとフォーカスの移動に使うキー */
const CLOSE_AND_FOCUS: UnassignableRow = {
  keys: ["escape", "tab", "shift+tab"],
  reason: "閉じるのとフォーカスの移動に使う",
};

const IME_REASON = "日本語入力が使う";

/** Windows と Linux で共通の行 */
const TEXT_EDITING: UnassignableRow = {
  // U2-2、U3-2、U4-4
  keys: ["ctrl+z", "ctrl+y", "ctrl+shift+z", "ctrl+x", "ctrl+c", "ctrl+v", "ctrl+a"].concat([
    "ctrl+insert",
    "shift+insert",
    "shift+delete",
  ]),
  reason: "文字の編集に使う",
};
const WINDOW_SWITCHING: UnassignableRow = {
  // U2-3、U3-4
  keys: ["alt+tab", "alt+space", "alt+escape", "alt+f4", "ctrl+alt+delete"],
  reason: "ウィンドウの切り替えと閉じるのに OS が使う",
};

/** OS ごとの行。Windows キーと Super キーの行は `unassignableReason` が見る */
const UNASSIGNABLE_BY_PLATFORM: Record<Platform, readonly UnassignableRow[]> = {
  macos: [
    // V2-10
    {
      keys: ["meta+z", "shift+meta+z", "meta+x", "meta+c", "meta+v", "meta+a"],
      reason: "編集のメニューが使う",
    },
    {
      keys: ["meta+q", "meta+h", "alt+meta+h", "meta+m"],
      reason: "アプリとウインドウのメニューが使う",
    },
    // U1-29
    {
      keys: ["ctrl+shift+j", "ctrl+shift+k", "ctrl+shift+l", "ctrl+shift+;", "ctrl+shift+'"].concat(
        ["alt+shift+z", "alt+shift+x"],
      ),
      reason: "日本語入力のモードの切り替えに使う",
    },
  ],
  windows: [
    TEXT_EDITING,
    WINDOW_SWITCHING,
    // U2-3、U2-11
    {
      keys: ["ctrl+escape", "ctrl+shift+escape", "alt+`"],
      reason: "スタート、タスクマネージャー、日本語入力のオンとオフに使う",
    },
  ],
  linux: [
    TEXT_EDITING,
    WINDOW_SWITCHING,
    // U3-4、U3-11、U3-14
    {
      keys: ["alt+f2", "alt+f5", "alt+f6", "alt+f7", "alt+f8", "alt+f10", "ctrl+alt+tab"],
      reason: "GNOME がウィンドウの管理に使う",
    },
  ],
};

/** OS のために取ってある Windows キーと Super キー（U2-17、U3-6、U4-1） */
export const OS_KEY_REASON = "OS のために取ってある";

function reasonsById(platform: Platform): Map<string, string> {
  const reasons = new Map<string, string>();
  for (const row of [CLOSE_AND_FOCUS, ...UNASSIGNABLE_BY_PLATFORM[platform]]) {
    for (const text of row.keys) {
      const sequence = parseKeySequence(text, platform);
      if (sequence?.kind !== "strokes") {
        throw new Error(`割り当てられないキー「${text}」を読めない`);
      }
      const id = keyStrokeId(sequence.strokes[0]);
      if (!reasons.has(id)) reasons.set(id, row.reason);
    }
  }
  return reasons;
}

const unassignableReasons = {
  macos: reasonsById("macos"),
  windows: reasonsById("windows"),
  linux: reasonsById("linux"),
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
  positionSearch: { down: "次のヒットへ", up: "前のヒットへ", enter: "開く" },
  studyPositions: { down: "次の局面", up: "前の局面" },
};

/** その場所の「断る」固定のキーの、1打の文字列から名前へ */
export function refusingFixedKeysIn(scope: KeybindingScope): Map<string, string> {
  return new Map(
    Object.entries(FIXED_KEYS[scope] ?? {}).map(([text, name]) => [
      keyStrokeId(fixedStroke(text)),
      name,
    ]),
  );
}

/** レジストリの操作に付いた固定のキー（棋譜検索の「次の行へ」の ↓）。設定のタブはその操作の行に鍵の記号を付けて出す */
export function fixedKeysOfCommand(command: CommandId): KeyStroke[] {
  const { scope, name } = COMMANDS[command];
  return Object.entries(FIXED_KEYS[scope] ?? {})
    .filter(([, fixedTo]) => fixedTo === name)
    .map(([text]) => fixedStroke(text));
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

/** 割り当てられない1打なら、その理由（表の上の行が先）。割り当てられるなら `null` */
function unassignableReason(stroke: KeyStroke, platform: Platform): string | null {
  const reason = unassignableReasons[platform].get(keyStrokeId(stroke));
  if (reason) return reason;
  if (stroke.pressed.by === "code" && isImeCode(stroke.pressed.code)) return IME_REASON;
  return platform !== "macos" && stroke.modifiers.meta ? OS_KEY_REASON : null;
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

  const fixed = refusingFixedKeysIn(scope);
  for (const [i, stroke] of sequence.strokes.entries()) {
    const key = keyStrokeLabel(stroke, platform);
    const reason = unassignableReason(stroke, platform);
    if (reason) return { kind: "unassignable", key, reason };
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
