import { useLayoutEffect, useRef, type SyntheticEvent } from "react";
import type { DockViewType } from "@/shared/lib/router/useURLParams";

export type DockRowControl = "toggle" | "up" | "down";

const FALLBACK: Record<DockRowControl, DockRowControl[]> = {
  toggle: ["toggle"],
  up: ["up", "down", "toggle"],
  down: ["down", "up", "toggle"],
};

/**
 * ドックのタブの一覧を変更した後に、操作した行にフォーカスを戻す。操作した要素にフォーカスがあった場合だけ戻す。
 *
 * 行には `data-dock-view`、行の中の操作には `data-row-control` を付ける。操作した要素を押せなくなった場合は、同じ行の別の操作に移動する。
 * 一覧を変更する前に `remember` を呼び出して、変更に失敗した場合は `forget` を呼び出す。
 */
export function useDockRowFocus(tabs: readonly DockViewType[]) {
  const listRef = useRef<HTMLUListElement>(null);
  const pending = useRef<{ key: DockViewType; control: DockRowControl } | null>(null);

  // WebKit は、フォーカスがある要素が DOM から削除されると、フォーカスを `<body>` に移動する。チェックを変更した行は、別の一覧に移動して、
  // 要素が作成し直される。
  useLayoutEffect(() => {
    const target = pending.current;
    if (!target) return;
    pending.current = null;

    const row = listRef.current?.querySelector(`[data-dock-view="${target.key}"]`);
    for (const control of FALLBACK[target.control]) {
      const el = row?.querySelector<HTMLInputElement | HTMLButtonElement>(
        `[data-row-control="${control}"]`,
      );
      if (el && !el.disabled) {
        el.focus();
        return;
      }
    }
  }, [tabs]);

  const remember = (
    event: SyntheticEvent<HTMLElement>,
    key: DockViewType,
    control: DockRowControl,
  ) => {
    pending.current = document.activeElement === event.currentTarget ? { key, control } : null;
  };
  const forget = () => {
    pending.current = null;
  };

  return { listRef, remember, forget };
}
