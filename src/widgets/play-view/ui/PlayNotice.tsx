import { useGameSession } from "@/entities/game-session";
import { useGameRecord } from "@/features/game-record";
import PlayView from "@/widgets/play-view/ui/PlayView";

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
