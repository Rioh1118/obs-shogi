import type { IndexHealth } from "@/entities/search";

type Progress = { isSearching: boolean; isDone: boolean; error: string | null };

export function progressText({ isSearching, isDone, error }: Progress): string {
  if (isSearching) return "検索中…";
  if (error) return "エラー";
  if (isDone) return "完了";
  return "待機中";
}

/** 索引に問題があることを示す文を返す。ない場合は `null` を返す。 */
export function indexNote(health: IndexHealth): string | null {
  switch (health) {
    case "building":
      return "索引の更新待ち";
    case "notRefreshed":
      return "索引を更新できていません";
    case "partiallyIndexed":
      return "一部を索引に入れられていません";
    case "notRefreshedAndPartiallyIndexed":
      return "更新できず、入れられなかった棋譜もあります";
    case "partiallyUnreadableAndIndexed":
      return "読めない場所と、入れられなかった棋譜があります";
    case "buildFailed":
      return "索引を作成できませんでした";
    case "partiallyUnreadable":
      return "読めなかった場所があります";
    case "notStarted":
      return "索引がありません";
    case "ok":
      return null;
    default: {
      const never: never = health;
      return never;
    }
  }
}

function noMatchText(health: IndexHealth, sessionStale: boolean): string {
  switch (health) {
    case "notRefreshed":
      return "一致する棋譜がありません（索引を更新できていないので、最近の追加は反映されていません）";
    case "buildFailed":
      return "索引を作成できなかったので検索できません（ワークスペースを読めるか確認してください）";
    case "partiallyIndexed":
      return "一致する棋譜がありません（索引に入れられなかった棋譜があるので、そこには当たりません）";
    case "notRefreshedAndPartiallyIndexed":
      return "一致する棋譜がありません（索引を更新できておらず、入れられなかった棋譜もあります）";
    case "partiallyUnreadableAndIndexed":
      return "一致する棋譜がありません（読めなかった場所と、索引に入れられなかった棋譜の両方があります）";
    case "partiallyUnreadable":
      return "一致する棋譜がありません（読み取れなかった場所があるので、そこの棋譜は検索に出ないか、最新でない可能性があります）";
    case "building":
      return "一致する棋譜がありません（索引の更新中なので、増える場合があります）";
    case "notStarted":
      return "一致する棋譜がありません（索引がまだ作成されていません）";
    case "ok":
      return sessionStale
        ? "一致する棋譜がありません（検索中に索引が動いたので、取り直すと変わる場合があります）"
        : "一致する棋譜がありません";
    default: {
      const never: never = health;
      return never;
    }
  }
}

type NoHitReason = {
  hasQuery: boolean;
  isSearching: boolean;
  error: string | null;
  indexHealth: IndexHealth;
  sessionStale: boolean;
};

/** ヒットが0件の場合に、一覧に表示する文を返す。 */
export function noHitText(reason: NoHitReason): string {
  if (!reason.hasQuery) return "検索する局面がありません";
  if (reason.isSearching) return "検索中…";
  if (reason.error) return `検索に失敗しました: ${reason.error}`;
  return noMatchText(reason.indexHealth, reason.sessionStale);
}
