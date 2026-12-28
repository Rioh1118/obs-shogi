import { DOUBLE_MODIFIER_WINDOW_MS } from "@/entities/keybinding/lib/doubleModifier";
import type {
  DoubleModifier,
  KeySequence,
  KeyStroke,
  PressedKey,
} from "@/entities/keybinding/lib/keySequence";
import { isImeCode } from "@/entities/keybinding/lib/refusal";
import { OS_KEY_REASON } from "@/entities/keybinding/lib/unassignable";
import type { Platform } from "@/shared/lib/platform";

/**
 * キーを記録する入力欄の値。
 * - `lonelyModifier`: 修飾キーを1回だけ押して離した
 * - `refused`: 割り当てに記載できないキーを押した。`subject` と `reason` は、理由の文の主語と
 *   述語である
 */
export type RecordedKeys =
  | { kind: "none" }
  | { kind: "lonelyModifier" }
  | { kind: "refused"; subject: string; reason: string }
  | { kind: "keys"; sequence: KeySequence };

export type RecorderEvent = {
  type: "keydown" | "keyup";
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  repeat: boolean;
  timeStamp: number;
};

type Modifier = DoubleModifier | "meta";

type Phase =
  | { kind: "idle" }
  | { kind: "down"; modifier: Modifier }
  | { kind: "up"; modifier: Modifier; at: number }
  | { kind: "secondDown"; modifier: Modifier; firstUpAt: number };

export type RecorderState = { recorded: RecordedKeys; phase: Phase };

export const EMPTY_RECORDER: RecorderState = {
  recorded: { kind: "none" },
  phase: { kind: "idle" },
};

const MODIFIER_OF_KEY: Record<string, Modifier> = {
  Shift: "shift",
  Control: "ctrl",
  Alt: "alt",
  Meta: "meta",
};

const IGNORED_KEYS = new Set(["CapsLock", "AltGraph", "Fn", "FnLock", "Unidentified", "Dead"]);

const IME_KEY_VALUES = new Set([
  "Eisu",
  "KanjiMode",
  "Zenkaku",
  "Hankaku",
  "ZenkakuHankaku",
  "Hiragana",
  "Katakana",
  "HiraganaKatakana",
  "Romaji",
  "Alphanumeric",
  "Convert",
  "NonConvert",
  "KanaMode",
]);

const NAMED_KEYS = new Set([
  "Enter",
  "Escape",
  "Tab",
  "Backspace",
  "Delete",
  "Insert",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

function strokeOfEvent(event: Omit<RecorderEvent, "type" | "repeat" | "timeStamp">): KeyStroke {
  const named = NAMED_KEYS.has(event.key) || /^F([1-9]|1[0-2])$/.test(event.key);
  const pressed: PressedKey =
    named || event.code === "" ? { by: "key", key: event.key } : { by: "code", code: event.code };
  return {
    modifiers: {
      ctrl: event.ctrlKey,
      alt: event.altKey,
      shift: event.shiftKey,
      meta: event.metaKey,
    },
    pressed,
  };
}

const META_DOUBLE: Record<Platform, { subject: string; reason: string }> = {
  macos: { subject: "⌘ の2回押しは", reason: "Siri に入力するのに OS が使う" },
  windows: { subject: "Win の2回押しは", reason: OS_KEY_REASON },
  linux: { subject: "Super の2回押しは", reason: OS_KEY_REASON },
};

function othersHeld(event: RecorderEvent, modifier: Modifier): boolean {
  return (
    (modifier !== "ctrl" && event.ctrlKey) ||
    (modifier !== "alt" && event.altKey) ||
    (modifier !== "shift" && event.shiftKey) ||
    (modifier !== "meta" && event.metaKey)
  );
}

function pushStroke(recorded: RecordedKeys, stroke: KeyStroke): RecordedKeys {
  if (
    recorded.kind === "keys" &&
    recorded.sequence.kind === "strokes" &&
    recorded.sequence.strokes.length < 3
  ) {
    const [first, ...rest] = recorded.sequence.strokes;
    return { kind: "keys", sequence: { kind: "strokes", strokes: [first, ...rest, stroke] } };
  }
  return { kind: "keys", sequence: { kind: "strokes", strokes: [stroke] } };
}

/**
 * キーのイベントを1つ適用した状態を返す。`timeStamp` の単位はミリ秒である。`keyup` を適用した後は、
 * `DOUBLE_MODIFIER_WINDOW_MS` を超えた時点で `settleRecorder` を呼び出す
 */
export function recordKey(
  state: RecorderState,
  event: RecorderEvent,
  platform: Platform,
): RecorderState {
  if (event.repeat || IGNORED_KEYS.has(event.key)) return state;
  const modifier = MODIFIER_OF_KEY[event.key];

  if (!modifier) {
    if (event.type === "keyup") return state;
    const idle: Phase = { kind: "idle" };
    if (IME_KEY_VALUES.has(event.key) && !isImeCode(event.code)) {
      return {
        recorded: { kind: "refused", subject: `${event.key} は`, reason: "日本語入力が使う" },
        phase: idle,
      };
    }
    return { recorded: pushStroke(state.recorded, strokeOfEvent(event)), phase: idle };
  }

  const { recorded, phase } = state;
  if (recorded.kind === "keys" || othersHeld(event, modifier)) {
    return { recorded, phase: { kind: "idle" } };
  }
  const same = phase.kind !== "idle" && phase.modifier === modifier;
  if (event.type === "keydown") {
    const second =
      same && phase.kind === "up" && event.timeStamp - phase.at <= DOUBLE_MODIFIER_WINDOW_MS;
    return {
      recorded,
      phase: second
        ? { kind: "secondDown", modifier, firstUpAt: phase.at }
        : { kind: "down", modifier },
    };
  }
  if (same && phase.kind === "down") {
    return { recorded, phase: { kind: "up", modifier, at: event.timeStamp } };
  }
  if (
    same &&
    phase.kind === "secondDown" &&
    event.timeStamp - phase.firstUpAt <= DOUBLE_MODIFIER_WINDOW_MS
  ) {
    const idle: Phase = { kind: "idle" };
    if (modifier === "meta") {
      return { recorded: { kind: "refused", ...META_DOUBLE[platform] }, phase: idle };
    }
    return { recorded: { kind: "keys", sequence: { kind: "double", modifier } }, phase: idle };
  }
  return { recorded, phase: { kind: "idle" } };
}

/**
 * 時間の経過を適用した状態を返す。修飾キーを1回だけ離してから、次のキーが押されていない場合は、
 * `lonelyModifier` にする。`now` の単位は、イベントの `timeStamp` と同じである
 */
export function settleRecorder(state: RecorderState, now: number): RecorderState {
  const { phase } = state;
  if (phase.kind !== "up" || now - phase.at <= DOUBLE_MODIFIER_WINDOW_MS) return state;
  return { recorded: { kind: "lonelyModifier" }, phase: { kind: "idle" } };
}
