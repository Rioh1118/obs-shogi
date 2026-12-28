/**
 * 検索と表示に使用する、対局の情報。`null` は、項目がないか、値が空であることを表す。`date` は
 * `YYYY/MM/DD` の形式で、日付として読み取れない場合も `null` になる。
 */
export type GameInfo = {
  sente: string | null;
  gote: string | null;
  event: string | null;
  date: string | null;
  openings: string[];
  timeLimit: string | null;
  site: string | null;
  tags: string[];
};
