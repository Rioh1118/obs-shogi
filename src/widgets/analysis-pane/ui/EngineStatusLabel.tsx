import type { EngineStatus } from "@/entities/analysis";
import type { EngineFailureNotice } from "@/entities/engine";
import { formatElapsed } from "@/widgets/analysis-pane/lib/elapsed";
import { useElapsedSeconds } from "@/widgets/analysis-pane/model/useElapsedSeconds";
import { EngineNoticeButton } from "@/widgets/analysis-pane/ui/EngineNoticeButton";

const STATUS_VIEW: Record<EngineStatus, { word: string; mark: string }> = {
  "no-engine": { word: "エンジンなし", mark: "idle" },
  starting: { word: "起動中…", mark: "idle" },
  "standing-by": { word: "待機中", mark: "idle" },
  analyzing: { word: "検討中", mark: "analyzing" },
  finished: { word: "検討完了", mark: "idle" },
  unresponsive: { word: "応答なし", mark: "warning" },
  exited: { word: "エンジン終了", mark: "danger" },
  failed: { word: "起動失敗", mark: "danger" },
  cancelled: { word: "起動を中止しました", mark: "danger" },
};

const FROM_BOOK_VIEW = { word: "定跡手", mark: "idle" };

// 「定跡手」の間も数え続けるために、`hidden` が true の場合もマウントしたままにする。
function SearchTimer({ searching, hidden }: { searching: boolean; hidden: boolean }) {
  const seconds = useElapsedSeconds(searching);
  if (hidden) return null;
  return <span className="analysis-controls__timer">{formatElapsed(seconds)}</span>;
}

type Props = {
  status: EngineStatus;
  /** 表示している候補手の全部が、定跡の指し手の場合に true にする。 */
  fromBook?: boolean;
  currentSfen: string | null;
  notice?: EngineFailureNotice | null;
  lastOutput?: string | null;
  onOpenSettings?: () => void;
};

export function EngineStatusLabel({
  status,
  fromBook = false,
  currentSfen,
  notice = null,
  lastOutput = null,
  onOpenSettings = () => {},
}: Props) {
  const hasSearch = status === "analyzing" || status === "finished";
  const { word, mark } = hasSearch && fromBook ? FROM_BOOK_VIEW : STATUS_VIEW[status];

  return (
    <div className={`analysis-controls__status analysis-controls__status--${mark}`}>
      <span className={`analysis-controls__dot analysis-controls__dot--${mark}`}></span>
      {notice ? (
        <EngineNoticeButton
          word={word}
          notice={notice}
          lastOutput={lastOutput}
          onOpenSettings={onOpenSettings}
        />
      ) : (
        <span className="analysis-controls__status-text">{word}</span>
      )}
      {hasSearch && (
        <SearchTimer key={currentSfen} searching={status === "analyzing"} hidden={fromBook} />
      )}
    </div>
  );
}
