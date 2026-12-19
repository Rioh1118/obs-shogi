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

/** 押しただけでは、続けて打つキーを待つのをやめない修飾キー（次の打鍵が Shift+F のことがある） */
const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"]);

/** 押したキーが何に合うか。1打のキーか、修飾キーの2回押し */
type Pressed = { kind: "stroke" } | { kind: "double"; modifier: DoubleModifier };

/**
 * 受ける場所を内側から順に見て、押したキーが割り当てに着くか始まりになる最初の場所で決める。
 * そこで受けない条件に当たるか、操作ができない状態なら、外側は見ずに降りる。
 * 始まりになれば、続きを待ち始める（`startWaiting`）
 */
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
      // 押し続けの繰り返しでは待ち始めない。止めるのは、1打の割り当てと同じ理由（下の繰り返しの分岐）
      event.preventDefault();
      if (!event.repeat) startWaiting(pending);
      return;
    }
    if (!binding) return;

    if (event.repeat && !COMMANDS[binding.command].repeats) {
      // 呼ばないが、止める。止めないと macOS のメニューの項目が同じキーで受け、押し続けの間ずっと動く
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
 * レジストリの割り当てを受ける、ただ1つの keydown の聞き手。**ページのルートで1回だけ使う。**
 *
 * `window` で、泡立ち（bubble）で聞く。部品は自分の要素か `document` で聞くので、これより先に走る。
 * 部品が `preventDefault()` したキーは受けない。受けない条件は `docs/spec/features/keybindings.md` の「受けない条件」。
 * 設定の記録の欄にフォーカスがある間は、何も受けない（`isRecordingKeys`）。
 * 割り当ては `keybindings.json` を読んだもので、読み終えるまでは受けない（`useKeybindingsFileLoader`）。
 *
 * 続けて打つキーの続きを待つ間だけは、`window` で捕捉（capture）して部品より先に受ける。
 * 続きのキーと Esc はここで止め（`stopPropagation()`）、部品には渡さない。続きに無いキーは止めずに通し、
 * 待っていないときと同じに受け直させる（仕様の「続けて打つキー」）。
 * macOS では、メニューの操作の項目もここで繋ぐ（`connectAppMenu`）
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

    /** 待っている間だけ、部品より先に受ける */
    const onKeyDownCapture = (event: KeyboardEvent) => {
      if (pending !== null && isRecordingKeys()) stopWaiting();
      if (pending === null || MODIFIER_KEYS.has(event.key)) return;
      if (event.key === "Escape" && !isImeComposing(event)) {
        // 待つのをやめるだけ。モーダルも閉じない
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
        // 押し続けの繰り返しで待つのをやめない。最初の1回で、もう受けている
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      const step = stepPending(pending, (stroke) => strokeMatches(stroke, event));
      if (step.kind === "miss") {
        // 止めずに通す。部品と、泡立ちで聞く `onKeyDown` が、待っていないときと同じに受け直す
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
      // 記録の欄が受けたキーは `defaultPrevented` で降りるが、欄が通す Esc と Tab もここで止める
      if (event.defaultPrevented || isRecordingKeys()) return;
      // 受けない条件2: 割り当てを読み終えていない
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
    // 別のウィンドウへ移って戻ると、離した出来事が届かないまま押した状態が残る。続きを待つのもやめる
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
