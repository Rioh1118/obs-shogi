import { useGameSession } from "@/entities/game-session";
import { useGameRecord } from "@/features/game-record";
import { isNoticePhase, playPhaseOf } from "@/widgets/play-view/lib/playPhase";
import PlayView from "@/widgets/play-view/ui/PlayView";

/** 棋譜を開いていない場合の画面に、対局の準備と、開始の失敗だけを表示する。 */
export default function PlayNotice() {
  const { view } = useGameSession();
  const { record } = useGameRecord();
  if (!isNoticePhase(playPhaseOf(view, record))) return null;

  return (
    <div className="play-notice">
      <PlayView />
    </div>
  );
}
