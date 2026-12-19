import { useEffect, useLayoutEffect, useRef } from "react";
import { Move } from "lucide-react";
import { startsAtOrigin, trialRowTexts, useGame } from "@/entities/game";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { focusKifuList, kifuListMarker } from "@/features/kifu-navigation-keys";
import { PassTurnButton, positionIssueOf, RearrangeButton } from "@/features/trial-board";
import Button from "@/shared/ui/Button/Button";
import "@/widgets/trial-list/ui/TrialList.scss";

const rowId = (index: number) => `trial-row-${index}`;

/**
 * 検討盤の一覧。検討盤の間、棋譜の一覧の場所に出る（`docs/spec/features/trial-board.md` の「画面構成」）。
 *
 * 見出しに検討盤の中の操作（手番を渡す）と「棋譜盤に戻る」を置く。
 * 0行目は手を指し始めた局面。元の局面なら棋譜の中の位置を添え、手番を渡した後は「変えた局面」。
 * 1行目からは指した手。行を押すとその行の局面へ移る。
 * 行の操作メニュー・分岐・コメントは持たない。
 *
 * フォーカスは一覧が持ち、いまの行に輪を描く（棋譜の一覧と同じ）。一覧の目印を付けるので、
 * 一覧の上の ↑ ↓ も手の移動として効き、検討盤の一覧の中を動く。
 */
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

  // 外されるときにフォーカスを持っていたら、入れ替わりに出る棋譜の一覧へ渡す。渡さないと body に落ち、
  // 一覧の ↑ ↓ が届かなくなる。外す前の DOM を見るので layout の後始末で問い、一覧が描かれた後に移す
  useLayoutEffect(() => {
    const root = rootRef.current;
    return () => {
      if (root?.contains(document.activeElement)) queueMicrotask(focusKifuList);
    };
  }, []);

  if (!trial) return null;

  const texts = trialRowTexts(trial);
  const atOrigin = startsAtOrigin(trial);
  // 置き直した局面が反則なら、0行目に断りの1行目を添える（エンジンには送らない）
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
        // 記号だけの切り替えは、押した塗りだけでは押したと読めない。いまのモードを言葉で添える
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
