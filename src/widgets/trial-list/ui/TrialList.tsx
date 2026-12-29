import { useEffect, useRef } from "react";
import { startsAtOrigin, trialRowTexts, useGame } from "@/entities/game";
import { kifuListMarker } from "@/features/kifu-navigation-keys";
import { positionIssueOf } from "@/features/trial-board";
import { useReturnFocusToKifuList } from "@/widgets/trial-list/model/useReturnFocusToKifuList";
import TrialListHead from "@/widgets/trial-list/ui/TrialListHead";
import TrialRow from "@/widgets/trial-list/ui/TrialRow";
import "@/widgets/trial-list/ui/TrialList.scss";

const rowId = (index: number) => `trial-row-${index}`;

function TrialList() {
  const { view, selectTrialRow } = useGame();
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { trial, currentTesuu: tesuu, currentMoveText } = view;
  const selected = trial?.selected ?? 0;

  useEffect(() => {
    listRef.current?.querySelector(`#${rowId(selected)}`)?.scrollIntoView?.({ block: "nearest" });
  }, [selected, trial?.rows.length]);

  useReturnFocusToKifuList(rootRef);

  if (!trial) return null;

  const texts = trialRowTexts(trial);
  const atOrigin = startsAtOrigin(trial);
  const startIssue = atOrigin ? null : positionIssueOf(trial.rows[0].sfen);
  const originPlace = tesuu === 0 ? "開始局面" : `${tesuu}手目（${currentMoveText}の後）`;

  return (
    <div
      className={`trial-list${trial.rearranging ? " trial-list--rearranging" : ""}`}
      ref={rootRef}
    >
      <TrialListHead rearranging={trial.rearranging} />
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
          <TrialRow
            key={index}
            id={rowId(index)}
            index={index}
            text={texts[index]}
            selected={index === selected}
            onSelect={() => selectTrialRow(index)}
          >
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
          </TrialRow>
        ))}
      </div>
    </div>
  );
}

export default TrialList;
