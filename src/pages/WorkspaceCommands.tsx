import { useAnalysisCommands } from "@/widgets/analysis-pane/model/useAnalysisCommands";
import { useCreateKifuCommand } from "@/features/create-file/model/useCreateKifuCommand";
import { useOpenFileSearchCommand } from "@/features/file-search";
import { useKifuNavigationKeys } from "@/features/kifu-navigation-keys";
import { useEndTrialOnGameStart, useTrialCommands } from "@/features/trial-board";
import { useShowResultOnGameOver } from "@/widgets/play-view/model/useShowResultOnGameOver";

/** 作業画面の全体で使用する操作を登録する。盤の値が変わるたびに再レンダリングするので、子を持たない。 */
export function WorkspaceCommands() {
  useKifuNavigationKeys();
  useOpenFileSearchCommand();
  useCreateKifuCommand();
  useAnalysisCommands();
  useTrialCommands();
  useEndTrialOnGameStart();
  useShowResultOnGameOver();
  return null;
}
