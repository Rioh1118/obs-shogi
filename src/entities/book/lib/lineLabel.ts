import type { BookRowLine } from "@/entities/book/lib/rows";
import type { BookLine } from "@/shared/api/wire.gen";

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
        hint: "この局面の先を辿れませんでした。局面を動かすと、もう一度辿ります。",
      };
    case "walked":
      return walkedLabel(line.line, baseTesuu);
  }
}

function walkedLabel({ stopped, plies }: BookLine, baseTesuu: number): BookLineLabel {
  const lastTesuu = baseTesuu + plies;
  switch (stopped) {
    case "brokenMove":
      return {
        text: "読めない手",
        continues: false,
        hint: "定跡の手を、この局面で指せません。ファイルが壊れているか、別の開始局面から作成された定跡の可能性があります。",
      };
    case "depthCap":
      return {
        text: `${lastTesuu}手目以降`,
        continues: true,
        hint: "辿る手数の上限に達しました。定跡はまだ続いている可能性があります。",
      };
    case "outOfBook":
      return plies <= 1
        ? { text: "行き止まり", continues: false }
        : { text: `→ ${lastTesuu}手目`, continues: true };
  }
}
