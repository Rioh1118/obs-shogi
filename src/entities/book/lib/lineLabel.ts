import type { BookLine } from "@/entities/book/model/types";
import type { BookRowLine } from "@/entities/book/lib/rows";

type BookLineLabel = {
  text: string;
  /** 定跡が、その指し手の後にも続いているかどうか */
  continues: boolean;
  /** `title` 属性とスクリーンリーダー用の説明。`text` だけで意味が分かる場合は存在しない */
  hint?: string;
};

/**
 * 定跡をたどった結果を、「この先」の列に表示する値に変換する。`baseTesuu` は現在の局面の手数である
 */
export function bookLineLabel(line: BookRowLine, baseTesuu: number): BookLineLabel {
  switch (line.state) {
    case "pending":
      return { text: "…", continues: false, hint: "定跡の先を辿っています" };

    case "failed":
      return {
        text: "—",
        continues: false,
        hint: "この局面の先を辿れませんでした。局面を動かすと引き直します",
      };

    case "walked":
      return walkedLabel(line.line, baseTesuu);
  }
}

function walkedLabel(line: BookLine, baseTesuu: number): BookLineLabel {
  if (line.stopped === "brokenMove") {
    return {
      text: "読めない手",
      continues: false,
      hint: "定跡に書かれている手をこの局面に当てられない。ファイルが壊れているか、別の初期配置に向けて作成された定跡",
    };
  }

  if (line.plies <= 1 && line.stopped === "outOfBook") {
    return { text: "行き止まり", continues: false };
  }

  const tesuu = baseTesuu + line.plies;

  if (line.stopped === "depthCap") {
    return {
      text: `${tesuu}手目以降`,
      continues: true,
      hint: "辿る手数の上限に当たった。定跡はまだ続いている可能性がある",
    };
  }

  return { text: `→ ${tesuu}手目`, continues: true };
}
