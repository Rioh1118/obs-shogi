import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { isUnmodified } from "@/shared/lib/keyEvent";

type ArrowKeyEvent = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

/**
 * 矢印で項目を移る並びの種類。`role` の値と同じ。
 *
 * タブの並びは横の ← → だけ（APG の Tabs）。択一は ↑ ↓ も同じに受ける（APG の Radio Group と、OS の `<input type="radio">`）
 */
export type RovingRole = "tab" | "radio";

function stepOf(e: ArrowKeyEvent, role: RovingRole): 1 | -1 | 0 {
  if (!isUnmodified(e)) return 0;
  if (e.key === "ArrowRight") return 1;
  if (e.key === "ArrowLeft") return -1;
  if (role === "radio" && e.key === "ArrowDown") return 1;
  if (role === "radio" && e.key === "ArrowUp") return -1;
  return 0;
}

/**
 * 押したキーの後にフォーカスを置く項目の位置。並びの中を動くキーでないか、移る先が無ければ `null`。
 *
 * 端では反対の端へ回る。押せない項目（`enabled` が偽）へは止まらない
 */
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
 * 並びの keydown を受けて、次の項目へフォーカスを移す。移した項目の位置を返し、呼んだ側がそれを選ぶ。
 *
 * 項目は並びの中の `role` を持つ要素で、並べた順に数える。移る先が無いときは既定の動きを止めない。
 * 止めると、外で矢印を聞く部品（課題局面の一覧の ↑ ↓ など）まで黙る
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
