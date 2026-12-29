import type { EnginePreset } from "@/entities/engine-presets";
import type { FileTreeNode } from "@/entities/file-tree";
import { absoluteDir } from "@/entities/file-tree/lib/relativeDir";
import type { GameStartRequest, Side } from "@/entities/game-session";
import type { RecordTarget } from "@/features/game-record";
import { FOLDER_GONE_MESSAGE } from "@/shared/ui/Form/folderFieldText";
import type { GameStartForm } from "@/widgets/game-start/lib/form";
import { playerProblem, playerSpecOf } from "@/widgets/game-start/lib/player";
import { folderExists } from "@/widgets/game-start/lib/recordFolder";
import type { GameStart } from "@/widgets/game-start/lib/startPosition";
import {
  TIME_PROBLEM_MESSAGES,
  timeProblem,
  toTimeLimit,
} from "@/widgets/game-start/lib/timeControl";

/** 開始する対局と、その記録先。 */
export type RecordedStart = { request: GameStartRequest; target: RecordTarget };

/** 入力欄の下に表示するエラーの文。問題がない場合は `null` である。 */
export type FormProblems = {
  players: Record<Side, string | null>;
  time: string | null;
  folder: string | null;
};

export function formProblems(
  form: GameStartForm,
  presets: readonly EnginePreset[],
  tree: FileTreeNode | null,
): FormProblems {
  const time = timeProblem(form.time);
  return {
    players: {
      black: playerProblem(form.players.black, presets),
      white: playerProblem(form.players.white, presets),
    },
    time: time && TIME_PROBLEM_MESSAGES[time],
    folder: folderExists(form.folder, tree) ? null : FOLDER_GONE_MESSAGE,
  };
}

/** 入力の値から、開始する対局を作成する。入力に問題がある場合と、ワークスペースがない場合は `null` を返す。 */
export function recordedStartOf(
  form: GameStartForm,
  start: GameStart | null,
  presets: readonly EnginePreset[],
  tree: FileTreeNode | null,
): RecordedStart | null {
  const { players, time, folder } = formProblems(form, presets, tree);
  if (players.black || players.white || time || folder) return null;

  const black = playerSpecOf(form.players.black, presets);
  const white = playerSpecOf(form.players.white, presets);
  if (start === null || black === null || white === null || tree === null) return null;

  const limit = toTimeLimit(form.time);
  return {
    request: {
      settings: {
        black,
        white,
        blackTime: limit,
        whiteTime: limit,
        startSfen: start.startSfen,
        initialMoves: start.initialMoves,
      },
    },
    target: {
      folder: absoluteDir(tree.path, form.folder),
      format: form.format,
      startsFrom: start.startsFrom,
    },
  };
}
