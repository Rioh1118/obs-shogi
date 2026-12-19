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

/**
 * 失敗の題。落ちた操作から引き、画面の状態からは引かない。
 *
 * 状態から引くと、行が並んでいるところで定跡を開き損ねたときに
 * 「定跡の先を辿れませんでした」が付き、題と本文が1つの帯の中で食い違う。
 *
 * `Record` なので、`origin` に綴りを足して題を足さないと tsc が落ちる。
 */
const NOTICE_TITLES: Record<BookFailure["origin"], string> = {
  open: "定跡を開けませんでした",
  lookup: "この局面を引けませんでした",
  // 引けてはいるので「読めませんでした」と言わない。落ちたのは先を辿る側だけ
  walk: "定跡の先を辿れませんでした",
  external: "定跡の操作を開始できませんでした",
};

/**
 * 定跡ビューの本体。ドックのタブの1枚。
 *
 * 盤を持たない。盤は AppLayout のものが現局面で、ここが出すのはその局面の指し手の一覧。
 * その手の先も定跡にあるかは、2枚目の盤ではなく列で出す（`docs/spec/features/book.md`）。
 *
 * 開いている定跡と引いた行は `BookProvider` が持つ。置き場の制約は
 * `app/providers/gates/BookPositionGate.tsx` の doc。
 */
function BookView() {
  const { view, failure } = useBook();
  const { view: gameView } = useGame();
  const { config } = useAppConfig();
  const { state: presetsState } = useEnginePresets();
  const { open, browse } = useBookOpening();

  // 並べ替えはこの画面が持つ。局面を跨いで保つが、設定には残さない。
  // いま何で並べて見ているかは作業中の視点で、恒久的な構成ではない
  const [sort, setSort] = useState<BookSort>(DEFAULT_BOOK_SORT);

  const preset = presetsState.presets.find((p) => p.id === presetsState.selectedPresetId) ?? null;
  const targets = bookOpenTargets({
    // 解析で使う定跡と同じ答え（`bookInUse`）。「使わない」と言った定跡をここにだけ残さない
    presetBookPath: preset && bookInUse(preset) ? preset.bookFilePath : null,
    presetName: preset?.label ?? null,
    recents: config?.book_recent_paths,
  });

  const table = (empty: string, rows: readonly BookRow[] = []) => (
    <BookTable
      rows={rows}
      sfen={gameView.currentSfen}
      // 検討盤の局面は、元の局面から選んでいる行の数だけ進んだ局面（行の SFEN の手数もそう数える）
      baseTesuu={gameView.currentTesuu + (gameView.trial?.selected ?? 0)}
      sort={sort}
      onSort={setSort}
      empty={empty}
    />
  );

  /**
   * 状態ごとの本体を、1つの値から出す。真偽値を並べると、引くのに失敗したときに
   * 「この局面はこの定跡にありません」と断言する形が作れてしまう。
   */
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
        // 何を開いているかを出す。GB 級は数分返らないので、
        // 無効になったボタンだけでは押し損ねたと読まれる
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

      // 引けていないので、定跡の中身は分からない。「載っていない」と混ぜない
      case "unavailable":
        return table("この局面は引けませんでした");

      case "rows":
        return table("", state.rows);

      default: {
        // 戻り値が `ReactNode` なので、これが無いと状態を足しても tsc が落ちず、本体が空になる
        const unhandled: never = state;
        return unhandled;
      }
    }
  };

  return (
    <section className="book-view">
      {/*
        失敗の帯は本体を消さずに添える。先を辿るのに失敗しても候補手は引けているので、
        表ごと消すと読める行まで見えなくなる。閉じるボタンは持たない（`InlineNotice` の doc）
      */}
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
