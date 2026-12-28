import { useEffect } from "react";
import { isImeComposing } from "@/shared/lib/keyEvent";
import { COMMANDS, KEYBINDING_SCOPES } from "@/entities/keybinding/model/commands";
import { connectAppMenu } from "@/entities/keybinding/model/appMenu";
import { activeHandlers, runnableHandler } from "@/entities/keybinding/model/commandHandlers";
import type { Keybinding } from "@/entities/keybinding/model/defaultKeybindings";
import { resolvedKeybindingsFor } from "@/entities/keybinding/model/keybindingsStore";
import { setPendingKeys } from "@/entities/keybinding/model/pendingKeys";
import { isRecordingKeys } from "@/entities/keybinding/model/useKeyRecorder";
import { DoubleModifierDetector } from "@/entities/keybinding/lib/doubleModifier";
import { keyStrokeLabel } from "@/entities/keybinding/lib/keyLabel";
import { strokeMatches, type DoubleModifier } from "@/entities/keybinding/lib/keySequence";
import {
  SEQUENCE_TIMEOUT_MS,
  startPending,
  stepPending,
  typedStrokes,
  type PendingSequence,
} from "@/entities/keybinding/lib/pendingSequence";
import {
  isComposingKey,
  isImeKey,
  isInTextFieldOrDialog,
  isPressingKey,
  isTextEditingKey,
} from "@/entities/keybinding/lib/refusal";
import { currentPlatform } from "@/shared/lib/platform";

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"]);

type Pressed = { kind: "stroke" } | { kind: "double"; modifier: DoubleModifier };

function dispatch(
  bindings: readonly Keybinding[],
  event: KeyboardEvent,
  pressed: Pressed,
  startWaiting: (pending: PendingSequence) => void,
): void {
  const matchesStroke = (stroke: Parameters<typeof strokeMatches>[0]) =>
    strokeMatches(stroke, event);

  for (const scope of KEYBINDING_SCOPES) {
    if (activeHandlers(scope, event.target).length === 0) continue;

    const inScope = bindings.filter((b) => COMMANDS[b.command].scope === scope);
    const binding = inScope.find(({ sequence }) =>
      pressed.kind === "double"
        ? sequence.kind === "double" && sequence.modifier === pressed.modifier
        : sequence.kind === "strokes" &&
          sequence.strokes.length === 1 &&
          matchesStroke(sequence.strokes[0]),
    );
    const pending = pressed.kind === "stroke" ? startPending(inScope, scope, matchesStroke) : null;
    if (!binding && !pending) continue;

    if (isTextEditingKey(event, scope === "commentNote")) return;
    if (isPressingKey(event)) return;

    if (pending) {
      event.preventDefault();
      if (!event.repeat) startWaiting(pending);
      return;
    }
    if (!binding) return;

    // macOS は、ページが `preventDefault()` を呼び出さないキーを、メニューの項目に渡す
    if (event.repeat && !COMMANDS[binding.command].repeats) {
      event.preventDefault();
      return;
    }

    const handler = runnableHandler(binding.command, event.target);
    if (!handler) return;

    event.preventDefault();
    handler.run(event);
    return;
  }
}

/**
 * `window` のキーのイベントを受け付けて、割り当ての操作を実行する。macOS では、メニューの項目も
 * 処理する。アプリの全体で1か所だけで使用する。`useKeybindingsFileLoader` の読み込みが
 * 完了するまでは、キーを受け付けない
 */
export function useKeybindingReceiver(): void {
  useEffect(() => {
    const platform = currentPlatform();
    const bindings = () => resolvedKeybindingsFor(platform)?.bindings ?? null;
    const detector = new DoubleModifierDetector();
    let composing = false;
    let pending: PendingSequence | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const stopWaiting = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending = null;
      setPendingKeys(null);
    };
    const wait = (next: PendingSequence) => {
      if (timer !== null) clearTimeout(timer);
      pending = next;
      timer = setTimeout(stopWaiting, SEQUENCE_TIMEOUT_MS);
      setPendingKeys(typedStrokes(next).map((stroke) => keyStrokeLabel(stroke, platform)));
    };
    const startWaiting = (next: PendingSequence) => {
      detector.reset();
      wait(next);
    };

    const feedDoubleModifier = (event: KeyboardEvent) => {
      const modifier = detector.feed({
        type: event.type === "keyup" ? "keyup" : "keydown",
        key: event.key,
        repeat: event.repeat,
        modifiers: {
          ctrl: event.ctrlKey,
          alt: event.altKey,
          shift: event.shiftKey,
          meta: event.metaKey,
        },
        ignored:
          isRecordingKeys() ||
          pending !== null ||
          isComposingKey(event, composing) ||
          isImeKey(event) ||
          isInTextFieldOrDialog(event.target),
        timeStamp: event.timeStamp,
      });
      const current = bindings();
      if (modifier === null || current === null) return;
      dispatch(current, event, { kind: "double", modifier }, startWaiting);
    };

    const onKeyDownCapture = (event: KeyboardEvent) => {
      if (pending !== null && isRecordingKeys()) stopWaiting();
      if (pending === null || MODIFIER_KEYS.has(event.key)) return;
      if (event.key === "Escape" && !isImeComposing(event)) {
        stopWaiting();
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (isComposingKey(event, composing) || isImeKey(event)) {
        stopWaiting();
        return;
      }
      if (event.repeat) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      const step = stepPending(pending, (stroke) => strokeMatches(stroke, event));
      if (step.kind === "miss") {
        stopWaiting();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (step.kind === "continue") {
        wait(step.pending);
        return;
      }
      stopWaiting();
      runnableHandler(step.binding.command, event.target)?.run(event);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      feedDoubleModifier(event);
      if (event.defaultPrevented || isRecordingKeys()) return;
      const current = bindings();
      if (current === null || isComposingKey(event, composing) || isImeKey(event)) return;
      dispatch(current, event, { kind: "stroke" }, startWaiting);
    };
    const onCompositionStart = () => {
      composing = true;
    };
    const onCompositionEnd = () => {
      composing = false;
    };
    // 別のウィンドウに移動すると、ブラウザは、キーを離したイベントをこのウィンドウに送らない
    const onBlur = () => {
      detector.reset();
      stopWaiting();
    };

    const disconnectMenu =
      platform === "macos" ? connectAppMenu(platform, () => composing) : () => {};

    window.addEventListener("keydown", onKeyDownCapture, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", feedDoubleModifier);
    window.addEventListener("compositionstart", onCompositionStart, true);
    window.addEventListener("compositionend", onCompositionEnd, true);
    window.addEventListener("blur", onBlur);
    return () => {
      stopWaiting();
      disconnectMenu();
      window.removeEventListener("keydown", onKeyDownCapture, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", feedDoubleModifier);
      window.removeEventListener("compositionstart", onCompositionStart, true);
      window.removeEventListener("compositionend", onCompositionEnd, true);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
}
