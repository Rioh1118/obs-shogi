import type { KifuHeaderField } from "@/entities/kifu/lib/kifuHeaderFields";

/** 入力欄のラベルを返す。`handicap` は、駒落ちの棋譜かどうかである。 */
export function headerLabel(field: KifuHeaderField, handicap: boolean): string {
  const [first, second] = handicap ? ["下手", "上手"] : ["先手", "後手"];
  switch (field) {
    case "sente":
      return first;
    case "senteShort":
      return `${first}の省略名`;
    case "gote":
      return second;
    case "goteShort":
      return `${second}の省略名`;
    case "event":
      return "棋戦";
    case "title":
      return "表題";
    case "opening":
      return "戦型";
    case "startTime":
      return "開始日時";
    case "endTime":
      return "終了日時";
    case "timeLimit":
      return "持ち時間";
    case "place":
      return "対局場所";
  }
}
