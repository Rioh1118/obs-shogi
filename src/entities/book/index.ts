export { BookProvider } from "@/entities/book/model/provider";
export { useBook } from "@/entities/book/model/useBook";
export type { BookContextType, BookFailure, BookViewState } from "@/entities/book/model/context";

// 載せるのはスライスの外に呼び出し側が居るものだけ。呼び出し側の無い名前を載せると、
// 次に触る人が正しい入口だと読む
export type { BookMove } from "@/entities/book/model/types";

// 表の組み立て。呼び出し側は定跡ビューだけだが、スライスの外なので載せる
export {
  countBarRatio,
  DEFAULT_BOOK_SORT,
  maxCount,
  nextBookSort,
  sortBookRows,
} from "@/entities/book/lib/rows";
export type { BookRow, BookSort, BookSortKey } from "@/entities/book/lib/rows";

export { bookLineLabel } from "@/entities/book/lib/lineLabel";
export { bookNoticeTier } from "@/entities/book/lib/noticeTier";

// 最近開いた定跡。`AppConfig` を読むとスライス横断になるので、設定へ書くのは呼び出し側
export {
  bookFileName,
  bookParentPath,
  readRecentBooks,
  rememberBook,
} from "@/entities/book/lib/recents";
