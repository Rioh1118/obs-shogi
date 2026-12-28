import { useState, type ReactNode } from "react";
import {
  bookFileName,
  bookNoticeTier,
  DEFAULT_BOOK_SORT,
  useBook,
  type BookFailure,
  type BookRow,
  type BookSort,
  type BookViewState,
} from "@/entities/book";
import { useAppConfig } from "@/entities/app-config";
import { bookInUse, useEnginePresets } from "@/entities/engine-presets";
import { useGame } from "@/entities/game";
import InlineNotice from "@/shared/ui/notification/InlineNotice";
import Spinner from "@/shared/ui/Spinner";
import { bookOpenTargets } from "@/widgets/book-view/lib/openTargets";
import { useBookOpening } from "@/widgets/book-view/model/useBookOpening";
import BookEmpty from "@/widgets/book-view/ui/BookEmpty";
import BookTable from "@/widgets/book-view/ui/BookTable";
import "@/widgets/book-view/ui/BookView.scss";

const NOTICE_TITLES: Record<BookFailure["origin"], string> = {
  open: "定跡を開けませんでした",
  lookup: "この局面を引けませんでした",
  walk: "定跡の先を辿れませんでした",
  external: "定跡の操作を開始できませんでした",
};

function BookView() {
  const { view, failure } = useBook();
  const { view: gameView } = useGame();
  const { config } = useAppConfig();
  const { state: presetsState } = useEnginePresets();
  const { open, browse } = useBookOpening();

  const [sort, setSort] = useState<BookSort>(DEFAULT_BOOK_SORT);

  const preset = presetsState.presets.find((p) => p.id === presetsState.selectedPresetId) ?? null;
  const targets = bookOpenTargets({
    presetBookPath: preset && bookInUse(preset) ? preset.bookFilePath : null,
    presetName: preset?.label ?? null,
    recents: config?.book_recent_paths,
  });

  const table = (empty: string, rows: readonly BookRow[] = []) => (
    <BookTable
      rows={rows}
      sfen={gameView.currentSfen}
      baseTesuu={gameView.currentTesuu + (gameView.trial?.selected ?? 0)}
      sort={sort}
      onSort={setSort}
      empty={empty}
    />
  );

  const body = (state: BookViewState): ReactNode => {
    switch (state.kind) {
      case "closed":
        return (
          <BookEmpty
            fromPreset={targets.fromPreset}
            recent={targets.recent}
            onOpen={(path) => void open(path)}
            onBrowse={() => void browse()}
          />
        );

      case "opening":
        return (
          <div className="book-view__busy">
            <Spinner placement="inline" label={`${bookFileName(state.path)} を読み込み中…`} />
          </div>
        );

      case "noPosition":
        return table("盤に局面がありません。棋譜を開くと、その局面の候補手が出ます");

      case "looking":
        return table("引いています…");

      case "absent":
        return table("この局面はこの定跡にありません");

      case "unavailable":
        return table("この局面は引けませんでした");

      case "rows":
        return table("", state.rows);

      default: {
        const unhandled: never = state;
        return unhandled;
      }
    }
  };

  return (
    <section className="book-view">
      {failure && (
        <div className="book-view__notice">
          <InlineNotice
            tier={bookNoticeTier(failure)}
            title={NOTICE_TITLES[failure.origin]}
            body={
              failure.error.path
                ? `${failure.error.message}（${failure.error.path}）`
                : failure.error.message
            }
          />
        </div>
      )}

      {body(view)}
    </section>
  );
}

export default BookView;
