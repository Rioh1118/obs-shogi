import { useEffect, useState, type RefObject } from "react";
import type { CommandId } from "@/entities/keybinding";

/** 戻す先。その操作の行か、検索の欄（文字の欄か、「キーで検索」の間はその欄。どちらも `data-search-field`） */
type FocusTarget = { kind: "row"; command: CommandId } | { kind: "search" };

/**
 * 「キーの割り当て」タブで、フォーカスを持つ要素が消える操作の後に、フォーカスをタブの中へ戻す。
 *
 * キーを変えるとそのキーのボタンは作り直され、「初期値に戻す」は押した後に消え、「キーで検索」の欄は終えると消える。
 * フォーカスは `<body>` へ落ち、設定のモーダルの閉じ込め（`Modal`）はカードから外れたときしか引き戻さないので、
 * 次の Tab が裏のアプリへ入る。**フォーカスがまだタブの中にあれば動かさない**（閉じたダイアログが元のボタンへ返した後）。
 * 行が無くなったとき（「変更したものだけ」で戻した行）と、行に押せるものが無いときは、検索の欄へ戻す
 */
export function useKeybindingsTabFocus(root: RefObject<HTMLElement | null>) {
  const [target, setTarget] = useState<FocusTarget | null>(null);

  useEffect(() => {
    const tab = root.current;
    if (!target || !tab) return;
    setTarget(null);
    if (tab.contains(document.activeElement)) return;
    const inRow =
      target.kind === "row"
        ? tab.querySelector<HTMLElement>(`[data-command="${target.command}"] button:not(:disabled)`)
        : null;
    (inRow ?? tab.querySelector<HTMLElement>("[data-search-field]"))?.focus();
  }, [target, root]);

  return setTarget;
}
