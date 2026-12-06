import { useEffect } from "react";
import { COMMANDS, KEYBINDING_SCOPES } from "./commands";
import { connectAppMenu } from "./appMenu";
import { activeHandlers, runnableHandler } from "./commandHandlers";
import { defaultKeybindingsFor, type Keybinding } from "./defaultKeybindings";
import { DoubleModifierDetector } from "../lib/doubleModifier";
import { strokeMatches, type KeySequence } from "../lib/keySequence";
import { currentPlatform } from "../lib/platform";
import {
  isComposingKey,
  isImeKey,
  isInTextFieldOrDialog,
  isPressingKey,
  isTextEditingKey,
} from "../lib/refusal";

/**
 * 受ける場所を内側から順に見て、押したキーが割り当てに合った最初の場所で操作を決める。
 * そこで受けない条件に当たるか、操作ができない状態なら、外側は見ずに降りる
 */
function dispatch(
  bindings: readonly Keybinding[],
  event: KeyboardEvent,
  matches: (sequence: KeySequence) => boolean,
): void {
  for (const scope of KEYBINDING_SCOPES) {
    if (activeHandlers(scope, event.target).length === 0) continue;

    const binding = bindings.find(
      (b) => COMMANDS[b.command].scope === scope && matches(b.sequence),
    );
    if (!binding) continue;

    const command = COMMANDS[binding.command];
    if (isTextEditingKey(event, command.scope === "commentNote")) return;
    if (isPressingKey(event)) return;
    if (event.repeat && !command.repeats) {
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
 * レジストリの割り当てを受ける、ただ1つの keydown の聞き手。**ページの根で1回だけ使う。**
 *
 * `window` で、泡立ち（bubble）で聞く。部品は自分の要素か `document` で聞くので、これより先に走る。
 * 部品が `preventDefault()` したキーは受けない。受けない条件は `docs/spec/features/keybindings.md` の「受けない条件」。
 * macOS では、メニューの操作の項目もここで繋ぐ（`connectAppMenu`）
 */
export function useKeybindingReceiver(): void {
  useEffect(() => {
    const platform = currentPlatform();
    const bindings = defaultKeybindingsFor(platform);
    const detector = new DoubleModifierDetector();
    let composing = false;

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
          isComposingKey(event, composing) ||
          isImeKey(event) ||
          isInTextFieldOrDialog(event.target),
        timeStamp: event.timeStamp,
      });
      if (modifier === null) return;
      dispatch(bindings, event, (s) => s.kind === "double" && s.modifier === modifier);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      feedDoubleModifier(event);
      if (event.defaultPrevented || isComposingKey(event, composing) || isImeKey(event)) return;
      dispatch(bindings, event, (s) => s.kind === "stroke" && strokeMatches(s.stroke, event));
    };
    const onCompositionStart = () => {
      composing = true;
    };
    const onCompositionEnd = () => {
      composing = false;
    };
    // 別のウィンドウへ移って戻ると、離した出来事が届かないまま押した状態が残る
    const onBlur = () => detector.reset();

    const disconnectMenu =
      platform === "macos" ? connectAppMenu(bindings, () => composing) : () => {};

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", feedDoubleModifier);
    window.addEventListener("compositionstart", onCompositionStart, true);
    window.addEventListener("compositionend", onCompositionEnd, true);
    window.addEventListener("blur", onBlur);
    return () => {
      disconnectMenu();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", feedDoubleModifier);
      window.removeEventListener("compositionstart", onCompositionStart, true);
      window.removeEventListener("compositionend", onCompositionEnd, true);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
}
