import type { IndexHealth } from "@/entities/search";

export type IndexNote = { text: string; tone: "wait" | "problem" };

const wait = (text: string): IndexNote => ({ text, tone: "wait" });
const problem = (text: string): IndexNote => ({ text, tone: "problem" });

/** 索引の状態が原因で、結果が不足する可能性があることを示す文を返す。ない場合は `null` を返す。 */
export function indexNote(health: IndexHealth, sessionStale: boolean): IndexNote | null {
  switch (health) {
    case "building":
      return wait("索引を更新しています。件数が増える場合があります。");
    case "notRefreshed":
      return problem("索引を更新できていないので、最近追加した棋譜は検索できません。");
    case "partiallyIndexed":
      return problem("索引に入れられなかった棋譜があります。その棋譜は検索できません。");
    case "notRefreshedAndPartiallyIndexed":
      return problem("索引を更新できていません。索引に入れられなかった棋譜もあります。");
    case "partiallyUnreadableAndIndexed":
      return problem("読み取れなかった場所と、索引に入れられなかった棋譜があります。");
    case "buildFailed":
      return problem(
        "索引を作成できませんでした。ワークスペースのフォルダを読み取れるかを確認してください。",
      );
    case "partiallyUnreadable":
      return problem(
        "読み取れなかった場所があります。その場所の棋譜は、検索できないか、最新ではない可能性があります。",
      );
    case "notStarted":
      return problem("索引がまだ作成されていません。");
    case "ok":
      return sessionStale
        ? wait(
            "検索している間に、索引が更新されました。もう一度検索すると、件数が変わる場合があります。",
          )
        : null;
    default: {
      const never: never = health;
      return never;
    }
  }
}

const WITHOUT_INDEX: ReadonlySet<IndexHealth> = new Set(["buildFailed", "notStarted"]);

type NoHitState = {
  hasQuery: boolean;
  isSearching: boolean;
  error: string | null;
  indexHealth: IndexHealth;
  sessionStale: boolean;
};

export type NoHitMessage = { title: string; detail: string | null };

/** ヒットが0件の場合に、一覧の位置に表示する文を返す。 */
export function noHitMessage(state: NoHitState): NoHitMessage {
  const { hasQuery, isSearching, error, indexHealth, sessionStale } = state;
  if (!hasQuery) return { title: "検索する局面がありません", detail: null };
  if (isSearching) return { title: "検索しています", detail: null };
  if (error) return { title: "検索できませんでした", detail: error };

  return {
    title: WITHOUT_INDEX.has(indexHealth) ? "検索できません" : "この局面がある棋譜はありません",
    detail: indexNote(indexHealth, sessionStale)?.text ?? null,
  };
}
