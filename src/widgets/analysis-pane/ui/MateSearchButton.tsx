import { Crown, Square } from "lucide-react";
import {
  isMateSearchRunning,
  useMateSearch,
  type MateSearchAvailability,
} from "@/entities/mate-search";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { canToggleMateSearch } from "@/widgets/analysis-pane/lib/mateSearchToggle";

const START_TITLE: Record<MateSearchAvailability, string> = {
  ready: "詰み探索",
  unset: "詰み探索に使うプリセットを設定で選択してください",
  incomplete: "詰み探索に使うプリセットのエンジンを設定で選択してください",
};

export function MateSearchButton({ currentSfen }: { currentSfen: string | null }) {
  const { state, availability, toggle } = useMateSearch();
  const running = isMateSearchRunning(state);

  const mateKey = useCommandKey("mateSearch.toggle");
  const label = running ? "詰み探索を中止" : START_TITLE.ready;
  const title =
    running || availability === "ready" ? withKey(label, mateKey) : START_TITLE[availability];

  return (
    <button
      className="analysis-controls__iconBtn"
      onClick={() => void toggle()}
      disabled={!canToggleMateSearch(state, availability, currentSfen)}
      title={title}
      aria-label={label}
    >
      {running ? (
        <Square className="analysis-controls__icon" />
      ) : (
        <Crown className="analysis-controls__icon" />
      )}
    </button>
  );
}
