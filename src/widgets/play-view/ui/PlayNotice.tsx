import { useGameSession } from "@/entities/game-session";
import { useGameRecord } from "@/features/game-record";
import PlayView from "@/widgets/play-view/ui/PlayView";

/**
 * 棋譜を開いていない間に、ようこそ画面の上へ出す対局の姿。
 *
 * その間はドックが無いので、対局のタブも無い。押した時に記録先が盤に載るので、
 * ここに出るのは、棋譜を作っている間（V0）と、始められなかった（V4）だけ。始められなかった回は
 * 盤が押す前の状態（ようこそ画面）へ戻るので、断りを出す場所がここしか無い
 */
function PlayNotice() {
  const { view } = useGameSession();
  const { record } = useGameRecord();

  const shown =
    view.kind === "starting" ||
    view.kind === "failed" ||
    record?.creating === true ||
    record?.createFailure != null;
  if (!shown) return null;

  return (
    <div className="play-notice">
      <PlayView />
    </div>
  );
}

export default PlayNotice;
