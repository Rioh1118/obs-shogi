import { FolderOpen, X } from "lucide-react";
import { bookFileName, useBook } from "@/entities/book";
import { useBookOpening } from "@/widgets/book-view/model/useBookOpening";
import "@/widgets/book-view/ui/BookControls.scss";

/**
 * 収録局面数の表示。
 *
 * 数えられない形式は `null` で来る。0 は本当に0局面なので、同じ綴りにすると
 * 局面数の書かれていない定跡が空の定跡に見える。
 */
function positionCount(count: number | null): string {
  return count === null ? "局面数は数えられない形式" : `${count.toLocaleString()} 局面`;
}

/**
 * 定跡ビューの操作列。ドックのタブと同じ行に出る。
 *
 * 左が「いま何を開いているか」、そのすぐ右が開く／閉じる。
 *
 * 収録局面数に「全部」と読ませない。出しているのは定跡が持っている局面の数で、
 * この局面の候補手の数でも、読み切った数でもない（`docs/state-transitions/book-view.md` の不変条件5）。
 *
 * 記号は、リポジトリの他の図案と同じく `lucide-react` から取る。
 */
function BookControls() {
  const { info, view, close } = useBook();
  const { browse } = useBookOpening();
  const isOpening = view.kind === "opening";

  return (
    <div className="book-controls">
      <div className="book-controls__status">
        {/*
          開いている最中を「開いていません」と言わない。`open_book` は上限も
          進捗も中断も持たないので、GB 級では数分このままになる。
          その間ずっと事実でない一文を出していると、押し損ねたと読まれる。

          一文と `role="status"` は本体の側（`BookView` の `__busy`）だけに置く。
          両方に置くと同じ文が上下に並び、live region が同じ行に2つ居ることになる。
          ここは他の状態と同じく「いま何を開いているか」だけを出す
        */}
        {view.kind === "opening" ? (
          <span className="book-controls__busy" title={view.path}>
            {bookFileName(view.path)}
          </span>
        ) : info === null ? (
          <span className="book-controls__idle">定跡を開いていません</span>
        ) : (
          <>
            {/* 狭いときは印と局面数が隠れるので、名前の説明にも載せる */}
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
            {/*
              読み損ねた欄があることを言い続ける。0 でないなら、表の応手、評価、
              深さ、出現回数の `—` は、もともと無いのでなく読み損ねたものかもしれない。
              局面数より前に置き、狭いときは局面数から隠れる
            */}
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
