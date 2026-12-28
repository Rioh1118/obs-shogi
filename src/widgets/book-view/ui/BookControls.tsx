import { FolderOpen, X } from "lucide-react";
import { bookFileName, useBook } from "@/entities/book";
import { useBookOpening } from "@/widgets/book-view/model/useBookOpening";
import "@/widgets/book-view/ui/BookControls.scss";

function positionCount(count: number | null): string {
  return count === null ? "局面数は数えられない形式" : `${count.toLocaleString()} 局面`;
}

function BookControls() {
  const { info, view, close } = useBook();
  const { browse } = useBookOpening();
  const isOpening = view.kind === "opening";

  return (
    <div className="book-controls">
      <div className="book-controls__status">
        {view.kind === "opening" ? (
          <span className="book-controls__busy" title={view.path}>
            {bookFileName(view.path)}
          </span>
        ) : info === null ? (
          <span className="book-controls__idle">定跡を開いていません</span>
        ) : (
          <>
            <span
              className="book-controls__name"
              title={[
                info.path,
                droppedLabel(info.droppedFields),
                positionCount(info.positionCount),
              ]
                .filter(Boolean)
                .join("\n")}
            >
              {bookFileName(info.path)}
            </span>
            {droppedLabel(info.droppedFields) && (
              <span
                className="book-controls__dropped"
                title="欄がずれている行がある。表の「—」は、もともと無いのか読み損ねたのかを区別できない"
              >
                {droppedLabel(info.droppedFields)}
              </span>
            )}
            <span className="book-controls__count">{positionCount(info.positionCount)}</span>
          </>
        )}
      </div>

      <div className="book-controls__actions" role="group" aria-label="定跡">
        <button
          type="button"
          className="book-controls__iconBtn"
          onClick={() => void browse()}
          disabled={isOpening}
          title="定跡を開く"
          aria-label="定跡を開く"
        >
          <FolderOpen className="book-controls__icon" />
        </button>
        <button
          type="button"
          className="book-controls__iconBtn"
          onClick={close}
          disabled={info === null && !isOpening}
          title={isOpening ? "開くのを中止" : "定跡を閉じる"}
          aria-label={isOpening ? "開くのを中止" : "定跡を閉じる"}
        >
          <X className="book-controls__icon" />
        </button>
      </div>
    </div>
  );
}

function droppedLabel(droppedFields: number | null): string | null {
  return droppedFields !== null && droppedFields > 0
    ? `読めない欄 ${droppedFields.toLocaleString()}`
    : null;
}

export default BookControls;
