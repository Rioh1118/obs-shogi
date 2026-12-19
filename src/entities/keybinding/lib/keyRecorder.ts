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
 * 押したキーを記録する。設定の記録のダイアログと「キーで検索」が使う（仕様の「キーを記録するダイアログ」）。
 *
 * - 修飾キーを押したまま別のキーを押すと1打。3打まで並べ、4打目はそのキーから並べ直す
 * - 欄が空のとき、修飾キーだけを押して離し、300ms 以内に同じ修飾キーをもう一度押して離すと2回押し
 * - 修飾キーを1回だけ押して離し、300ms のうちに次を押さなければ、何も入れずに知らせる（`settleRecorder`）
 * - 欄に打鍵があるときは、修飾キーだけを押しても記録しない
 *
 * 時刻は渡された値だけを見る。時計を自分で読まないので、テストで時刻を渡せる
 */

/** 記録したもの */
export type RecordedKeys =
  | { kind: "none" }
  /** 修飾キーを1回だけ押して離した */
  | { kind: "lonelyModifier" }
  /** 記録できないもの（⌘ の2回押し、日本語入力のキー）。`subject` は知らせの主語（「⌘ の2回押しは」） */
  | { kind: "refused"; subject: string; reason: string }
  | { kind: "keys"; sequence: KeySequence };

/** 記録に要るキーの出来事。`KeyboardEvent` から作る */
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

/** 押しても何も記録しないキー */
const IGNORED_KEYS = new Set(["CapsLock", "AltGraph", "Fn", "FnLock", "Unidentified", "Dead"]);

/** 日本語入力の値（W5-30）。`code` が日本語入力のキーの位置でないもの（JIS 配列の半角/全角）も拾う */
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

/** `key` で照合する名前のあるキー（`keySequence.ts` の書き方の名前と同じもの） */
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

/** 押したキーを1打にする。名前のあるキーと F1〜F12 は `key`、ほかは押した位置（`code`）で見る（仕様の「照合」） */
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

/** ⌘・Windows キー・Super キーの2回押しの名前と、記録できない理由（仕様の「割り当てられないキー」） */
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

/** 1つの出来事を当てる */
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
      // `code` だけでは US 配列の「`」と見分けられないので、`key` で日本語入力のキーと分かったら断る
      return {
        recorded: { kind: "refused", subject: `${event.key} は`, reason: "日本語入力が使う" },
        phase: idle,
      };
    }
    return { recorded: pushStroke(state.recorded, strokeOfEvent(event)), phase: idle };
  }

  const { recorded, phase } = state;
  // 欄に打鍵があるときは、修飾キーだけを押しても記録しない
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
 * 時が経ったことを当てる。修飾キーを1回だけ離してから 300ms 押さなければ、1回だけの修飾キーとして知らせる。
 * 呼ぶ側は、修飾キーを離したら 300ms 後にこれを呼ぶ
 */
export function settleRecorder(state: RecorderState, now: number): RecorderState {
  const { phase } = state;
  if (phase.kind !== "up" || now - phase.at <= DOUBLE_MODIFIER_WINDOW_MS) return state;
  return { recorded: { kind: "lonelyModifier" }, phase: { kind: "idle" } };
}
