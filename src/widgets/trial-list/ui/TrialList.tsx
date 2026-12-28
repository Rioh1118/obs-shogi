import { useEffect, useLayoutEffect, useRef } from "react";
import { Move } from "lucide-react";
import { startsAtOrigin, trialRowTexts, useGame } from "@/entities/game";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { focusKifuList, kifuListMarker } from "@/features/kifu-navigation-keys";
import { PassTurnButton, positionIssueOf, RearrangeButton } from "@/features/trial-board";
import Button from "@/shared/ui/Button/Button";
import "@/widgets/trial-list/ui/TrialList.scss";

const rowId = (index: number) => `trial-row-${index}`;

function TrialList() {
  const { view, selectTrialRow, exitTrial } = useGame();
  const exitKey = useCommandKey("trial.exit");
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const trial = view.trial;
  const selected = trial?.selected ?? 0;

  useEffect(() => {
    listRef.current?.querySelector(`#${rowId(selected)}`)?.scrollIntoView?.({ block: "nearest" });
  }, [selected, trial?.rows.length]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    return () => {
      if (root?.contains(document.activeElement)) queueMicrotask(focusKifuList);
    };
  }, []);

  if (!trial) return null;

  const texts = trialRowTexts(trial);
  const atOrigin = startsAtOrigin(trial);
  const startIssue = atOrigin ? null : positionIssueOf(trial.rows[0].sfen);
  const tesuu = view.currentTesuu;
  const originPlace = tesuu === 0 ? "開始局面" : `${tesuu}手目（${view.currentMoveText}の後）`;

  return (
    <div
      className={`trial-list${trial.rearranging ? " trial-list--rearranging" : ""}`}
      ref={rootRef}
    >
      <div className="trial-list__head">
        <span className="trial-list__title">検討盤</span>
        <div className="trial-list__actions">
          <PassTurnButton />
          <RearrangeButton />
          <Button
            size="sm"
            motion={false}
            onClick={exitTrial}
            title={withKey("棋譜盤に戻る", exitKey)}
          >
            棋譜盤に戻る
          </Button>
        </div>
      </div>
      {trial.rearranging && (
        <div className="trial-list__mode" role="status">
          <Move size={14} aria-hidden="true" />
          <span className="trial-list__mode-name">局面編集中</span>
          <span className="trial-list__mode-hint">Esc で終える</span>
        </div>
      )}
      <div
        className="trial-list__rows"
        ref={listRef}
        {...kifuListMarker}
        role="grid"
        aria-label="検討盤"
        tabIndex={0}
        aria-activedescendant={rowId(selected)}
      >
        {trial.rows.map((row, index) => (
          <div
            key={index}
            id={rowId(index)}
            role="row"
            aria-selected={index === selected}
            className={`trial-row${index === selected ? " trial-row--active" : ""}`}
            onClick={() => selectTrialRow(index)}
          >
            <div className="trial-row__num" role="gridcell">
              {index === 0 ? "" : index}
            </div>
            <div className="trial-row__text" role="gridcell">
              {texts[index]}
            </div>
            {row.kind === "start" && startIssue && (
              <div className="trial-row__issue" role="gridcell" title={startIssue}>
                {startIssue}
              </div>
            )}
            {row.kind === "start" && atOrigin && (
              <div className="trial-row__place" role="gridcell" title={originPlace}>
                {originPlace}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default TrialList;
