import { bookFileName, type BookViewState } from "@/entities/book";
import type { BookInfo } from "@/shared/api/wire.gen";

function positionCountText(count: number | null): string {
  return count === null ? "局面数は数えられない形式" : `${count.toLocaleString()} 局面`;
}

function droppedFieldsText(count: number | null): string | null {
  return count !== null && count > 0 ? `読めない欄 ${count.toLocaleString()}` : null;
}

type Props = {
  view: BookViewState;
  info: BookInfo | null;
};

/** ドックの見出しに表示する、開いている定跡の名前と局面の数。 */
export function BookStatus({ view, info }: Props) {
  if (view.kind === "opening") {
    return (
      <span className="book-controls__busy" title={view.path}>
        {bookFileName(view.path)}
      </span>
    );
  }
  if (info === null) {
    return <span className="book-controls__idle">定跡を開いていません</span>;
  }

  const dropped = droppedFieldsText(info.droppedFields);
  const positions = positionCountText(info.positionCount);
  return (
    <>
      <span
        className="book-controls__name"
        title={[info.path, dropped, positions].filter(Boolean).join("\n")}
      >
        {bookFileName(info.path)}
      </span>
      {dropped && (
        <span
          className="book-controls__dropped"
          title="読み込めない値がある行があります。表の「—」は、値がない場合と、読み込めなかった場合の両方を示します。"
        >
          {dropped}
        </span>
      )}
      <span className="book-controls__count">{positions}</span>
    </>
  );
}
