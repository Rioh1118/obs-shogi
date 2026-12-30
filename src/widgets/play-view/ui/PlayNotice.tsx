import { isNoticePhase } from "@/widgets/play-view/lib/playPhase";
import { usePlayPhase } from "@/widgets/play-view/model/usePlayPhase";
import PlayView from "@/widgets/play-view/ui/PlayView";

/** 棋譜を開いていない場合の画面に、対局の準備、開始の失敗、終局の結果だけを表示する。 */
export default function PlayNotice() {
  const phase = usePlayPhase();
  if (!isNoticePhase(phase)) return null;

  return (
    <div className="play-notice">
      <PlayView />
    </div>
  );
}
