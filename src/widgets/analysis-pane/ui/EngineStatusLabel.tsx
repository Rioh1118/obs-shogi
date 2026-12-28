import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import type { EngineStatus } from "@/entities/analysis";
import type { EngineFailureNotice } from "@/entities/engine";
import { formatElapsed } from "@/widgets/analysis-pane/lib/elapsed";
import { EngineStatusDetail } from "@/widgets/analysis-pane/ui/EngineStatusDetail";

const STATUS_VIEW: Record<EngineStatus, { word: string; mark: string; timer: boolean }> = {
  "no-engine": { word: "エンジンなし", mark: "idle", timer: false },
  starting: { word: "起動中…", mark: "idle", timer: false },
  "standing-by": { word: "待機中", mark: "idle", timer: false },
  analyzing: { word: "検討中", mark: "analyzing", timer: true },
  finished: { word: "検討完了", mark: "idle", timer: true },
  unresponsive: { word: "応答なし", mark: "warning", timer: false },
  exited: { word: "エンジン終了", mark: "danger", timer: false },
  failed: { word: "起動失敗", mark: "danger", timer: false },
  cancelled: { word: "起動を中止しました", mark: "danger", timer: false },
};

const FROM_BOOK_VIEW = { word: "定跡手", mark: "idle", timer: false };

type Props = {
  status: EngineStatus;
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
  const [elapsed, setElapsed] = useState(0);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const lastSfenRef = useRef<string | null>(null);

  const view =
    fromBook && (status === "analyzing" || status === "finished")
      ? FROM_BOOK_VIEW
      : STATUS_VIEW[status];
  const searching = status === "analyzing";
  const showsTimer = view.timer;
  const hasNotice = notice !== null;

  const closeDetail = useCallback(() => setAnchor(null), []);

  const handleToggleDetail = (event: MouseEvent<HTMLButtonElement>) => {
    const { currentTarget } = event;
    setAnchor((open) => (open ? null : currentTarget.getBoundingClientRect()));
  };

  const handleOpenSettings = () => {
    closeDetail();
    onOpenSettings();
  };

  useEffect(() => {
    if (!hasNotice) setAnchor(null);
  }, [hasNotice]);

  useEffect(() => {
    if (!searching) {
      startedAtRef.current = null;
      if (!showsTimer) setElapsed(0);
      return;
    }

    if (startedAtRef.current === null) {
      startedAtRef.current = Date.now();
      setElapsed(0);
    }
    const timer = setInterval(() => {
      if (startedAtRef.current === null) return;
      setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [searching, showsTimer]);

  useEffect(() => {
    if (currentSfen === lastSfenRef.current) return;
    lastSfenRef.current = currentSfen;
    if (searching) startedAtRef.current = Date.now();
    setElapsed(0);
  }, [currentSfen, searching]);

  return (
    <div className={`analysis-controls__status analysis-controls__status--${view.mark}`}>
      <span className={`analysis-controls__dot analysis-controls__dot--${view.mark}`}></span>
      {notice ? (
        <button
          className="analysis-controls__status-text analysis-controls__status-text--button"
          aria-expanded={anchor !== null}
          onClick={handleToggleDetail}
        >
          {view.word}
        </button>
      ) : (
        <span className="analysis-controls__status-text">{view.word}</span>
      )}
      {notice && anchor && (
        <EngineStatusDetail
          notice={notice}
          lastOutput={lastOutput}
          anchor={anchor}
          onOpenSettings={handleOpenSettings}
          onClose={closeDetail}
        />
      )}
      {view.timer && <span className="analysis-controls__timer">{formatElapsed(elapsed)}</span>}
    </div>
  );
}
