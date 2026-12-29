import type { CSSProperties, ReactNode } from "react";
import {
  bookLineLabel,
  countBarRatio,
  maxCount,
  nextBookSort,
  sortBookRows,
  type BookRow,
  type BookSort,
  type BookSortKey,
} from "@/entities/book";
import { bookMoveTexts } from "@/widgets/book-view/lib/moveTexts";
import "@/widgets/book-view/ui/BookTable.scss";

function formatValue(value: number | null): string {
  if (value === null) return "—";
  return value > 0 ? `+${value}` : `${value}`;
}

function formatCount(count: number | null): string {
  return count === null ? "—" : count.toLocaleString();
}

type SortButtonProps = {
  sortKey: BookSortKey;
  sort: BookSort;
  onSort: (sort: BookSort) => void;
  title?: string;
  children: ReactNode;
};

function SortButton({ sortKey, sort, onSort, title, children }: SortButtonProps) {
  return (
    <button
      type="button"
      className={`book-table__sort ${sort.key === sortKey ? "book-table__sort--active" : ""}`}
      onClick={() => onSort(nextBookSort(sort, sortKey))}
      title={title}
    >
      {children}
    </button>
  );
}

type SortHeaderProps = Pick<SortButtonProps, "sortKey" | "sort" | "onSort"> & {
  label: string;
  /** 列の幅を決めるクラス。 */
  className: string;
};

function SortHeader({ label, className, ...sorting }: SortHeaderProps) {
  const isActive = sorting.sort.key === sorting.sortKey;
  const isDescending = sorting.sort.desc;
  return (
    <th
      scope="col"
      className={className}
      aria-sort={isActive ? (isDescending ? "descending" : "ascending") : "none"}
    >
      <SortButton {...sorting}>
        {label}
        <span aria-hidden="true" className="book-table__caret">
          {isActive ? (isDescending ? "▾" : "▴") : ""}
        </span>
      </SortButton>
    </th>
  );
}

type RowProps = { row: BookRow; sfen: string | null; baseTesuu: number; barBase: number };

function MoveRow({ row: { move, line }, sfen, baseTesuu, barBase }: RowProps) {
  const texts = bookMoveTexts(sfen, move);
  const ahead = bookLineLabel(line, baseTesuu);
  const count = formatCount(move.count);
  const barStyle = {
    "--book-bar-fill": `${countBarRatio(move.count, barBase) * 100}%`,
  } as CSSProperties;

  return (
    <tr className="book-table__row">
      <td className="book-table__move" title={texts.move}>
        {texts.move}
      </td>
      <td className="book-table__num">{formatValue(move.value)}</td>
      <td className="book-table__num book-table__dim">{move.depth ?? "—"}</td>
      <td className="book-table__count" title={count}>
        <span className="book-table__count-num">{count}</span>
        <span className="book-table__bar" aria-hidden="true" style={barStyle} />
      </td>
      <td className="book-table__dim" title={texts.ponder}>
        {texts.ponder}
      </td>
      <td
        className={`book-table__ahead ${ahead.continues ? "book-table__ahead--continues" : "book-table__dim"}`}
        title={ahead.hint ?? ahead.text}
      >
        {ahead.text}
      </td>
    </tr>
  );
}

type Props = {
  rows: readonly BookRow[];
  sfen: string | null;
  /** 盤に表示している局面の手数。「この先」の手数を数える基準である。 */
  baseTesuu: number;
  sort: BookSort;
  onSort: (sort: BookSort) => void;
  /** 行がない場合に表示する文。 */
  empty: string;
};

/** 定跡の指し手の表。 */
function BookTable({ rows, sfen, baseTesuu, sort, onSort, empty }: Props) {
  const barBase = maxCount(rows);
  const sorting = { sort, onSort };

  return (
    <div className="book-table">
      <table className="book-table__grid">
        <thead>
          <tr>
            <th scope="col" className="book-table__th--move">
              <SortButton sortKey="book" title="定跡に書かれている順に戻す" {...sorting}>
                指し手
              </SortButton>
            </th>
            <SortHeader sortKey="value" label="評価" className="book-table__th--num" {...sorting} />
            <SortHeader sortKey="depth" label="深さ" className="book-table__th--num" {...sorting} />
            <SortHeader
              sortKey="count"
              label="出現回数"
              className="book-table__th--count"
              {...sorting}
            />
            <th scope="col" className="book-table__th--ponder">
              応手
            </th>
            <th scope="col" className="book-table__th--ahead">
              この先
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td className="book-table__empty" colSpan={6}>
                {empty}
              </td>
            </tr>
          )}
          {sortBookRows(rows, sort).map((row) => (
            <MoveRow
              key={row.move.usiMove}
              row={row}
              sfen={sfen}
              baseTesuu={baseTesuu}
              barBase={barBase}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default BookTable;
