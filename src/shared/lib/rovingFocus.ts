import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { isUnmodified } from "@/shared/lib/keyEvent";

type ArrowKeyEvent = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

/** 項目の `role`。`tab` は左右の矢印キーだけ、他は上下の矢印キーも使用する（WAI-ARIA APG の Tabs、Radio Group、Menu） */
export type RovingRole = "tab" | "radio" | "menuitemradio" | "menuitemcheckbox";

function stepOf(e: ArrowKeyEvent, role: RovingRole): 1 | -1 | 0 {
  if (!isUnmodified(e)) return 0;
  if (e.key === "ArrowRight") return 1;
  if (e.key === "ArrowLeft") return -1;
  if (role !== "tab" && e.key === "ArrowDown") return 1;
  if (role !== "tab" && e.key === "ArrowUp") return -1;
  return 0;
}

export function rovingIndexAfter(
  e: ArrowKeyEvent,
  current: number,
  enabled: readonly boolean[],
  role: RovingRole,
): number | null {
  const step = stepOf(e, role);
  if (step === 0 || current < 0) return null;
  const count = enabled.length;
  for (let offset = 1; offset < count; offset++) {
    const index = (((current + step * offset) % count) + count) % count;
    if (enabled[index]) return index;
  }
  return null;
}

/**
 * 矢印キーで、次の有効な項目をフォーカスして、その位置を返す。端の次は、反対の端の項目である。
 *
 * 移動した場合だけ `preventDefault` を呼び出す。移動しない場合は `null` を返す。項目の選択は、呼び出し側が実行する。
 */
export function moveRovingFocus(
  event: ReactKeyboardEvent<HTMLElement>,
  role: RovingRole,
): number | null {
  const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(`[role="${role}"]`)];
  const next = rovingIndexAfter(
    event,
    items.indexOf(event.target as HTMLButtonElement),
    items.map((item) => !item.disabled),
    role,
  );
  if (next === null) return null;
  event.preventDefault();
  items[next].focus();
  return next;
}
