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
import type { CSSProperties } from "react";
import { bookMoveTexts } from "@/widgets/book-view/lib/moveTexts";
import "@/widgets/book-view/ui/BookTable.scss";

type Props = {
  rows: readonly BookRow[];
  sfen: string | null;
  baseTesuu: number;
  sort: BookSort;
  onSort: (sort: BookSort) => void;
  empty: string;
};

const SORTABLE: { key: BookSortKey; label: string }[] = [
  { key: "value", label: "評価" },
  { key: "depth", label: "深さ" },
  { key: "count", label: "出現回数" },
];

function formatValue(value: number | null): string {
  if (value === null) return "—";
  return value > 0 ? `+${value}` : `${value}`;
}

function formatCount(count: number | null): string {
  return count === null ? "—" : count.toLocaleString();
}

function ariaSort(sort: BookSort, key: BookSortKey): "ascending" | "descending" | "none" {
  if (sort.key !== key) return "none";
  return sort.desc ? "descending" : "ascending";
}

function BookTable({ rows, sfen, baseTesuu, sort, onSort, empty }: Props) {
  const sorted = sortBookRows(rows, sort);
  const barBase = maxCount(rows);

  const sortableHeader = ({ key, label }: { key: BookSortKey; label: string }) => {
    const active = sort.key === key;
    const column = key === "count" ? "book-table__th--count" : "book-table__th--num";
    return (
      <th key={key} scope="col" className={column} aria-sort={ariaSort(sort, key)}>
        <button
          type="button"
          className={`book-table__sort ${active ? "book-table__sort--active" : ""}`}
          onClick={() => onSort(nextBookSort(sort, key))}
        >
          {label}
          <span aria-hidden="true" className="book-table__caret">
            {active ? (sort.desc ? "▾" : "▴") : ""}
          </span>
        </button>
      </th>
    );
  };

  return (
    <div className="book-table">
      <table className="book-table__grid">
        <thead>
          <tr>
            <th scope="col" className="book-table__th--move">
              <button
                type="button"
                className={`book-table__sort ${sort.key === "book" ? "book-table__sort--active" : ""}`}
                onClick={() => onSort(nextBookSort(sort, "book"))}
                title="定跡に書かれている順に戻す"
              >
                指し手
              </button>
            </th>
            {SORTABLE.map(sortableHeader)}
            <th scope="col" className="book-table__th--ponder">
              応手
            </th>
            <th scope="col" className="book-table__th--ahead">
              この先
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 && (
            <tr>
              <td className="book-table__empty" colSpan={6}>
                {empty}
              </td>
            </tr>
          )}
          {sorted.map((row) => {
            const label = bookLineLabel(row.line, baseTesuu);
            const texts = bookMoveTexts(sfen, row.move);

            return (
              <tr key={row.move.usiMove} className="book-table__row">
                <td className="book-table__move" title={texts.move}>
                  {texts.move}
                </td>
                <td className="book-table__num">{formatValue(row.move.value)}</td>
                <td className="book-table__num book-table__dim">{row.move.depth ?? "—"}</td>
                <td className="book-table__count" title={formatCount(row.move.count)}>
                  <span className="book-table__count-num">{formatCount(row.move.count)}</span>
                  <span
                    className="book-table__bar"
                    aria-hidden="true"
                    style={
                      {
                        "--book-bar-fill": `${countBarRatio(row.move.count, barBase) * 100}%`,
                      } as CSSProperties
                    }
                  />
                </td>
                <td className="book-table__dim" title={texts.ponder}>
                  {texts.ponder}
                </td>
                <td
                  className={`book-table__ahead ${label.continues ? "book-table__ahead--continues" : "book-table__dim"}`}
                  title={label.hint ?? label.text}
                >
                  {label.text}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default BookTable;
