import { useGameSession } from "@/entities/game-session";
import { useGameRecord } from "@/features/game-record";
import PlayView from "./PlayView";

/**
 * 棋譜を開いていない間に、ようこそ画面の上へ出す対局の姿。
 *
 * その間はドックが無いので、対局のタブも無い。ようこそ画面から始めると、始めている間（V0）・
 * 始められなかった（V4）・棋譜を作成できずに中断した（V5）を出す場所がここしか無い。
 * 対局中と終局後は記録先の棋譜が盤に載っているので、ここには出ない
 */
function PlayNotice() {
  const { view } = useGameSession();
  const { record } = useGameRecord();

  const shown =
    view.kind === "starting" ||
    view.kind === "failed" ||
    (view.kind === "over" && record?.notCreated === true);
  if (!shown) return null;

  return (
    <div className="play-notice">
      <PlayView />
    </div>
  );
}

export default PlayNotice;
