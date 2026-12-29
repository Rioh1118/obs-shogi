import { Crown, Square } from "lucide-react";
import {
  isMateSearchRunning,
  useMateSearch,
  type MateSearchAvailability,
} from "@/entities/mate-search";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { canToggleMateSearch } from "@/widgets/analysis-pane/lib/mateSearchToggle";
import { AnalysisIconButton } from "@/widgets/analysis-pane/ui/AnalysisIconButton";

const START_TITLE: Record<MateSearchAvailability, string> = {
  ready: "詰み探索",
  unset: "詰み探索に使うプリセットを設定で選択してください",
  incomplete: "詰み探索に使うプリセットのエンジンを設定で選択してください",
};

export function MateSearchButton({ currentSfen }: { currentSfen: string | null }) {
  const { state, availability, toggle } = useMateSearch();
  const mateKey = useCommandKey("mateSearch.toggle");

  const running = isMateSearchRunning(state);
  const label = running ? "詰み探索を中止" : START_TITLE.ready;

  return (
    <AnalysisIconButton
      icon={running ? Square : Crown}
      label={label}
      title={
        running || availability === "ready" ? withKey(label, mateKey) : START_TITLE[availability]
      }
      disabled={!canToggleMateSearch(state, availability, currentSfen)}
      onClick={() => void toggle()}
    />
  );
}
