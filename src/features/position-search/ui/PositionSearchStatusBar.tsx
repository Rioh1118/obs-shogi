import "@/features/position-search/ui/PositionSearchStatusBar.scss";

import type { IndexHealth } from "@/entities/search";

type Props = {
  hitsCount: number;
  statusText: string;
  /** 索引の具合。旗を並べ直さない。順を持つのは `indexHealth` 1つ */
  indexHealth: IndexHealth;
  /** この検索が走っている間に索引が動いた。索引の具合とは別の話 */
  sessionStale: boolean;
  /** ワークスペースの監視が外の変化を拾えていない。索引の具合とは別の語で並べる */
  watchLost: boolean;
  error: string | null;
};

/**
 * 索引の具合を言う短い語を返す。言うことが無ければ `null`。
 *
 * 待てば直るものと、直しに行くべきものを同じ語にしない。
 * 走査が失敗したときに「更新待ち」と出すと利用者は待ち続けるが、
 * 再試行の導線は無いので、待っても何も起きない。
 */
function indexNote(health: IndexHealth): string | null {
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
      // 具合が増えたら tsc がここで止める。黙って既定へ落ちない
      const never: never = health;
      return never;
    }
  }
}

/** 監視が外の変化を拾えていないときの語。外で足した棋譜は、フォーカスか操作の後まで検索に出ない */
const WATCH_LOST_NOTE = "アプリ外の変更を自動で反映できていません";

export default function PositionSearchStatusBar({
  hitsCount,
  statusText,
  indexHealth,
  sessionStale,
  watchLost,
  error,
}: Props) {
  const note = indexNote(indexHealth);

  return (
    <section className="pos-search-status" aria-label="検索状態">
      <span className="pos-search-status__item">一致: {hitsCount}</span>
      <span className="pos-search-status__item">{statusText}</span>

      {note && (
        <span className="pos-search-status__item pos-search-status__item--warn">{note}</span>
      )}

      {watchLost && (
        <span className="pos-search-status__item pos-search-status__item--warn">
          {WATCH_LOST_NOTE}
        </span>
      )}

      {/* 索引そのものは健全でも、この検索の途中で動いていれば結果は取りこぼす */}
      {!note && sessionStale && (
        <span className="pos-search-status__item pos-search-status__item--warn">
          検索中に索引が動きました
        </span>
      )}

      {error && (
        <span className="pos-search-status__item pos-search-status__item--error">{error}</span>
      )}
    </section>
  );
}
