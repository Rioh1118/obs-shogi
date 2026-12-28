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

let recorders = 0;

export function isRecordingKeys(): boolean {
  return recorders > 0;
}

type Options = {
  /** 修飾キーがない Enter キーを押した場合に呼び出す。指定しない場合は、Enter キーも記録する */
  onEnter?: () => void;
};

/**
 * 押したキーを記録する入力欄の状態を返す。`fieldProps` は、フォーカスできる要素に指定する。その
 * 要素にフォーカスがある間は、`useKeybindingReceiver` がキーを受け付けない。Ctrl、Alt、
 * Meta を同時に押していない Escape キーと Tab キーは記録しない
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
