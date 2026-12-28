import type { VisibleTier } from "@/shared/lib/notification/types";
import type { NavigationOutcome } from "@/features/position-search/model/usePositionHitNavigation";

/** ヒットを開けない理由。`no-path` は、索引が棋譜のパスを返さないことを示す */
export type RefusalReason = "no-path" | Exclude<NavigationOutcome, "started">;

export const REFUSALS: Record<RefusalReason, { tier: VisibleTier; title: string; body: string }> = {
  "no-path": {
    tier: "danger",
    title: "この棋譜の場所が分かりません",
    body: "検索の索引が、この結果の置き場を返していません。索引が更新されるまで、この結果からは開けません。",
  },
  "tree-unavailable": {
    tier: "warning",
    title: "ワークスペースの一覧をまだ読み込めていません",
    body: "一覧を読み込めたあと、もう一度お試しください。",
  },
  "not-in-tree": {
    tier: "danger",
    title: "この棋譜を開けません",
    body: "ワークスペースの一覧にこの棋譜がありません。移動・削除されたか、索引がまだ古い可能性があります。一覧から別のヒットを選択してください。",
  },
};
