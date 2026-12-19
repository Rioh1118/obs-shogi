import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { DOUBLE_MODIFIER_WINDOW_MS } from "@/entities/keybinding/lib/doubleModifier";
import {
  EMPTY_RECORDER,
  recordKey,
  settleRecorder,
  type RecordedKeys,
  type RecorderState,
} from "@/entities/keybinding/lib/keyRecorder";
import { currentPlatform } from "@/shared/lib/platform";

/**
 * 記録の欄が開いている数。0 でなければ、`useKeybindingReceiver` はキーを受けない。
 * 記録の欄は自分でキーを受けて `preventDefault()` するが、修飾キーの2回押しは keyup で決まるので、
 * それだけでは `useKeybindingReceiver` が「棋譜検索を開く」を呼んでしまう
 */
let recorders = 0;

/** いま記録の欄にフォーカスがあるか */
export function isRecordingKeys(): boolean {
  return recorders > 0;
}

type Options = {
  /**
   * 修飾キーの無い Enter を押したとき。渡せば、Enter は記録せずにこれを呼ぶ（記録のダイアログの「決める」）。
   * 渡さなければ Enter も記録する（「キーで検索」）
   */
  onEnter?: () => void;
};

/**
 * 押したキーを記録する欄の hook。返す `fieldProps` を、フォーカスを持てる要素に付ける。
 *
 * 欄にフォーカスがある間は、欄が先にキーを受けて `preventDefault()` し、`useKeybindingReceiver` も macOS のメニューの項目も
 * 動かない（仕様の「キーを記録するダイアログ」）。Esc（閉じる）と Tab・Shift+Tab（フォーカスを移す）は記録しない
 */
export function useKeyRecorder({ onEnter }: Options = {}) {
  const [state, setState] = useState<RecorderState>(EMPTY_RECORDER);
  const focused = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const platform = currentPlatform();

  const release = useCallback(() => {
    if (focused.current) recorders -= 1;
    focused.current = false;
  }, []);

  useEffect(
    () => () => {
      release();
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [release],
  );

  const feed = (event: KeyboardEvent<HTMLElement>) => {
    const { key, ctrlKey, altKey, shiftKey, metaKey } = event;
    const passes = (key === "Escape" || key === "Tab") && !ctrlKey && !altKey && !metaKey;
    if (passes) return;
    event.preventDefault();
    if (event.type === "keydown" && key === "Enter" && onEnter) {
      if (!ctrlKey && !altKey && !shiftKey && !metaKey) {
        if (!event.repeat) onEnter();
        return;
      }
    }
    const native = event.nativeEvent;
    setState((prev) =>
      recordKey(
        prev,
        {
          type: event.type === "keyup" ? "keyup" : "keydown",
          key,
          code: event.code,
          ctrlKey,
          altKey,
          shiftKey,
          metaKey,
          repeat: event.repeat,
          timeStamp: native.timeStamp,
        },
        platform,
      ),
    );
    if (event.type === "keyup") {
      if (timer.current !== null) clearTimeout(timer.current);
      const at = native.timeStamp;
      timer.current = setTimeout(
        () => setState((prev) => settleRecorder(prev, at + DOUBLE_MODIFIER_WINDOW_MS + 1)),
        DOUBLE_MODIFIER_WINDOW_MS + 1,
      );
    }
  };

  const reset = useCallback(() => setState(EMPTY_RECORDER), []);

  return {
    recorded: state.recorded as RecordedKeys,
    reset,
    fieldProps: {
      onKeyDown: feed,
      onKeyUp: feed,
      onFocus: () => {
        if (!focused.current) recorders += 1;
        focused.current = true;
      },
      onBlur: () => {
        release();
        setState((prev) => ({ ...prev, phase: { kind: "idle" } }));
      },
    },
  };
}
