import { useState } from "react";
import {
  bookFileName,
  bookNoticeTier,
  DEFAULT_BOOK_SORT,
  useBook,
  type BookFailure,
  type BookSort,
  type BookViewState,
} from "@/entities/book";
import { useGame } from "@/entities/game";
import InlineNotice from "@/shared/ui/notification/InlineNotice";
import Spinner from "@/shared/ui/Spinner";
import { useBookOpening } from "@/widgets/book-view/model/useBookOpening";
import { useBookTargets } from "@/widgets/book-view/model/useBookTargets";
import BookEmpty from "@/widgets/book-view/ui/BookEmpty";
import BookTable from "@/widgets/book-view/ui/BookTable";
import "@/widgets/book-view/ui/BookView.scss";

const NOTICE_TITLES: Record<BookFailure["origin"], string> = {
  open: "定跡を開けませんでした",
  lookup: "この局面を引けませんでした",
  walk: "定跡の先を辿れませんでした",
  external: "定跡の操作を開始できませんでした",
};

type TableState = Exclude<BookViewState, { kind: "closed" | "opening" }>;

/** 表に行がない場合の文。 */
const EMPTY_TEXT: Record<TableState["kind"], string> = {
  noPosition: "盤に局面がありません。棋譜を開くと、その局面の候補手が出ます",
  looking: "引いています…",
  absent: "この局面はこの定跡にありません",
  unavailable: "この局面は引けませんでした",
  rows: "",
};

function FailureNotice({ failure }: { failure: BookFailure }) {
  const { message, path } = failure.error;
  return (
    <div className="book-view__notice">
      <InlineNotice
        tier={bookNoticeTier(failure)}
        title={NOTICE_TITLES[failure.origin]}
        body={path ? `${message}（${path}）` : message}
      />
    </div>
  );
}

function ClosedBody() {
  const { fromPreset, recent } = useBookTargets();
  const { open, browse } = useBookOpening();
  return (
    <BookEmpty
      fromPreset={fromPreset}
      recent={recent}
      onOpen={(path) => void open(path)}
      onBrowse={() => void browse()}
    />
  );
}

type TableBodyProps = { state: TableState; sort: BookSort; onSort: (sort: BookSort) => void };

function TableBody({ state, sort, onSort }: TableBodyProps) {
  const { view } = useGame();
  return (
    <BookTable
      rows={state.kind === "rows" ? state.rows : []}
      sfen={view.currentSfen}
      baseTesuu={view.currentTesuu + (view.trial?.selected ?? 0)}
      sort={sort}
      onSort={onSort}
      empty={EMPTY_TEXT[state.kind]}
    />
  );
}

function BookView() {
  const { view, failure } = useBook();
  const [sort, setSort] = useState<BookSort>(DEFAULT_BOOK_SORT);

  return (
    <section className="book-view">
      {failure && <FailureNotice failure={failure} />}
      {view.kind === "closed" ? (
        <ClosedBody />
      ) : view.kind === "opening" ? (
        <div className="book-view__busy">
          <Spinner placement="inline" label={`${bookFileName(view.path)} を読み込み中…`} />
        </div>
      ) : (
        <TableBody state={view} sort={sort} onSort={setSort} />
      )}
    </section>
  );
}

export default BookView;
