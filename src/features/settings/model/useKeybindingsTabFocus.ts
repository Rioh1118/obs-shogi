import { useEffect, useState, type RefObject } from "react";
import type { CommandId } from "@/entities/keybinding";

type FocusTarget =
  { kind: "row"; command: CommandId; opener?: HTMLElement | null } | { kind: "search" };

/**
 * 次の描画の後に、操作の行または検索の入力欄にフォーカスを移動する関数を返す。
 *
 * `root` の中にフォーカスがある場合は移動しない。`opener` が残っている場合は、
 * `opener` に移動する。行のボタンを押せない場合は、検索の入力欄に移動する。
 */
export function useKeybindingsTabFocus(root: RefObject<HTMLElement | null>) {
  const [target, setTarget] = useState<FocusTarget | null>(null);

  useEffect(() => {
    const tab = root.current;
    if (!target || !tab) return;
    setTarget(null);
    if (tab.contains(document.activeElement)) return;
    if (target.kind === "row" && target.opener && tab.contains(target.opener)) {
      target.opener.focus();
      return;
    }
    const inRow =
      target.kind === "row"
        ? tab.querySelector<HTMLElement>(`[data-command="${target.command}"] button:not(:disabled)`)
        : null;
    (inRow ?? tab.querySelector<HTMLElement>("[data-search-field]"))?.focus();
  }, [target, root]);

  return setTarget;
}
