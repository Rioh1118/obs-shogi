import type { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import type { BranchPlan } from "@/entities/kifu/model/cursor";

export type PlanByTe = ReadonlyMap<number, number>;

/**
 * 分岐の計画を、手数から変化の番号を取得する表に変換する。同じ `te` の選択が複数ある場合は、後の
 * 選択を使用する
 */
export function planByTe(forkPointers: BranchPlan | undefined): PlanByTe {
  const byTe = new Map<number, number>();
  for (const p of forkPointers ?? []) byTe.set(p.te, p.forkIndex);
  return byTe;
}

export type AdvanceResult = {
  moved: boolean;
  forkIndex: number | null;
};

const NOT_MOVED: AdvanceResult = { moved: false, forkIndex: null };

/**
 * 分岐の計画に従って1手進む。`moved` は、進んだ場合は真、手順の最後の場合は偽になる。`forkIndex`
 * は、この1手で実際に選択した変化の番号で、変化を選択しなかった場合は `null` になる。
 *
 * 計画の選択が棋譜に存在しない変化を指す場合は、選択を無視して、現在の手順を1手進む。
 *
 * @throws {Error} 盤で再生できない手の場合
 */
export function advanceWithPlan(player: KifuPlayer, plan: PlanByTe): AdvanceResult {
  const te = player.tesuu + 1;
  if (!player.currentStream[te]) return NOT_MOVED;

  const forkIndex = plan.get(te);
  if (forkIndex !== undefined && Number.isInteger(forkIndex) && forkIndex >= 0) {
    if (player.forkAndForward(forkIndex)) return { moved: true, forkIndex };
  }

  return player.forward() ? { moved: true, forkIndex: null } : NOT_MOVED;
}

const NO_PLAN: PlanByTe = new Map();

/**
 * 変化を新しく選択しないで、現在の手順を1手進む。変化の中では、その変化の続きに進む。返す値と例外は
 * `advanceWithPlan` と同じである
 */
export function advanceCurrentLine(player: KifuPlayer): AdvanceResult {
  return advanceWithPlan(player, NO_PLAN);
}

export const PLAN_WALK_LIMIT = 10000;

/**
 * 分岐の計画に従って、最後の手まで進む。
 *
 * @throws {Error} 盤で再生できない手がある場合と、`PLAN_WALK_LIMIT` 手進んでも最後の手に到達しない
 *   場合
 */
export function advanceToLeafWithPlan(player: KifuPlayer, plan: PlanByTe): void {
  for (let steps = 0; steps <= PLAN_WALK_LIMIT; steps += 1) {
    if (!advanceWithPlan(player, plan).moved) return;
  }
  throw new Error("plan walk overflows");
}
