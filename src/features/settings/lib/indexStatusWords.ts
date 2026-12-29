import type { IndexHealth, IndexUiState } from "@/entities/search";

export type IndexStatusWord = {
  tone: "warn" | "work" | "plain";
  label: string;
};

const STAGE_LABEL: Record<IndexUiState["state"], string> = {
  Restoring: "復元中",
  Building: "作成中",
  Updating: "更新中",
  Empty: "未作成",
  Ready: "準備完了",
};

const WATCH_LOST_WORD: IndexStatusWord = {
  tone: "warn",
  label: "アプリ外の変更を自動で反映できていません",
};

function wordForIndex(state: IndexUiState["state"], health: IndexHealth): IndexStatusWord {
  switch (health) {
    case "notRefreshed":
      return { tone: "warn", label: "更新できていません" };
    case "buildFailed":
      return { tone: "warn", label: "作成できませんでした" };
    case "partiallyUnreadable":
      return { tone: "warn", label: "一部を読めていません" };
    case "partiallyIndexed":
      return { tone: "warn", label: "一部を索引に入れられていません" };
    case "notRefreshedAndPartiallyIndexed":
      return { tone: "warn", label: "更新できず、入れられなかった棋譜もあります" };
    case "partiallyUnreadableAndIndexed":
      return { tone: "warn", label: "読めない場所と、入れられなかった棋譜があります" };
    case "notStarted":
      return { tone: "plain", label: "未作成" };
    case "building":
      return { tone: "work", label: STAGE_LABEL[state] };
    case "ok":
      return { tone: "plain", label: "準備完了" };
    default: {
      const never: never = health;
      return never;
    }
  }
}

/** 局面検索の索引の状態を示す語を返す。ファイルの監視が停止している場合は、監視の語を最後に加える。索引に問題がない場合は、監視の語だけを返す。 */
export function indexStatusWords(
  state: IndexUiState["state"],
  health: IndexHealth,
  watchLost: boolean,
): IndexStatusWord[] {
  if (!watchLost) return [wordForIndex(state, health)];
  return health === "ok" ? [WATCH_LOST_WORD] : [wordForIndex(state, health), WATCH_LOST_WORD];
}
