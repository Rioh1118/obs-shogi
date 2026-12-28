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

export type KeyRefusal =
  | { kind: "unassignable"; key: string; reason: string }
  | { kind: "unassignableInFileSearch"; key: string }
  | { kind: "fixed"; key: string; fixedTo: string };

type UnassignableRow = { keys: readonly string[]; reason: string };

const CLOSE_AND_FOCUS: UnassignableRow = {
  keys: ["escape", "tab", "shift+tab"],
  reason: "閉じるのとフォーカスの移動に使う",
};

const IME_REASON = "日本語入力が使う";

const TEXT_EDITING: UnassignableRow = {
  keys: ["ctrl+z", "ctrl+y", "ctrl+shift+z", "ctrl+x", "ctrl+c", "ctrl+v", "ctrl+a"].concat([
    "ctrl+insert",
    "shift+insert",
    "shift+delete",
  ]),
  reason: "文字の編集に使う",
};
const WINDOW_SWITCHING: UnassignableRow = {
  keys: ["alt+tab", "alt+space", "alt+escape", "alt+f4", "ctrl+alt+delete"],
  reason: "ウィンドウの切り替えと閉じるのに OS が使う",
};

const UNASSIGNABLE_BY_PLATFORM: Record<Platform, readonly UnassignableRow[]> = {
  macos: [
    {
      keys: ["meta+z", "shift+meta+z", "meta+x", "meta+c", "meta+v", "meta+a"],
      reason: "編集のメニューが使う",
    },
    {
      keys: ["meta+q", "meta+h", "alt+meta+h", "meta+m"],
      reason: "アプリとウインドウのメニューが使う",
    },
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
    {
      keys: ["ctrl+escape", "ctrl+shift+escape", "alt+`"],
      reason: "スタート、タスクマネージャー、日本語入力のオンとオフに使う",
    },
  ],
  linux: [
    TEXT_EDITING,
    WINDOW_SWITCHING,
    {
      keys: ["alt+f2", "alt+f5", "alt+f6", "alt+f7", "alt+f8", "alt+f10", "ctrl+alt+tab"],
      reason: "GNOME がウィンドウの管理に使う",
    },
  ],
};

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

export function refusingFixedKeysIn(scope: KeybindingScope): Map<string, string> {
  return new Map(
    Object.entries(FIXED_KEYS[scope] ?? {}).map(([text, name]) => [
      keyStrokeId(fixedStroke(text)),
      name,
    ]),
  );
}

export function fixedKeysOfCommand(command: CommandId): KeyStroke[] {
  const { scope, name } = COMMANDS[command];
  return Object.entries(FIXED_KEYS[scope] ?? {})
    .filter(([, fixedTo]) => fixedTo === name)
    .map(([text]) => fixedStroke(text));
}

function isUnmodifiedOrShift({ modifiers }: KeyStroke): boolean {
  return !modifiers.ctrl && !modifiers.alt && !modifiers.meta;
}

function typesInFileSearch(stroke: KeyStroke): boolean {
  const { pressed, modifiers } = stroke;
  if (pressed.by === "key" && /^F([1-9]|1[0-2])$/.test(pressed.key)) return false;
  if (isUnmodifiedOrShift(stroke)) return true;
  const modified = modifiers.ctrl || modifiers.alt || modifiers.meta;
  return modified && pressed.by === "key" && MOVE_AND_DELETE_KEYS.has(pressed.key);
}

function unassignableReason(stroke: KeyStroke, platform: Platform): string | null {
  const reason = unassignableReasons[platform].get(keyStrokeId(stroke));
  if (reason) return reason;
  if (stroke.pressed.by === "code" && isImeCode(stroke.pressed.code)) return IME_REASON;
  return platform !== "macos" && stroke.modifiers.meta ? OS_KEY_REASON : null;
}

/** `scope` の操作に割り当てられない理由を返す。割り当てられる場合は `null` を返す */
export function refusalOf(
  sequence: KeySequence,
  scope: KeybindingScope,
  platform: Platform,
): KeyRefusal | null {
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
