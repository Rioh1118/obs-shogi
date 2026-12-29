import { useState } from "react";
import type { EngineFailureNotice } from "@/entities/engine";
import { EngineStatusDetail } from "@/widgets/analysis-pane/ui/EngineStatusDetail";

type Props = {
  word: string;
  notice: EngineFailureNotice;
  lastOutput: string | null;
  onOpenSettings: () => void;
};

/** エンジンの失敗の通知がある間の、状態の語。押すと、通知の内容を表示する。 */
export function EngineNoticeButton({ word, notice, lastOutput, onOpenSettings }: Props) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const close = () => setAnchor(null);
  const handleOpenSettings = () => {
    close();
    onOpenSettings();
  };

  return (
    <>
      <button
        className="analysis-controls__status-text analysis-controls__status-text--button"
        aria-expanded={anchor !== null}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect())}
      >
        {word}
      </button>
      {anchor && (
        <EngineStatusDetail
          notice={notice}
          lastOutput={lastOutput}
          anchor={anchor}
          onOpenSettings={handleOpenSettings}
          onClose={close}
        />
      )}
    </>
  );
}
