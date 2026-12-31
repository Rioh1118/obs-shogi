export { BoardPreviewScope } from "@/entities/game/model/BoardPreviewScope";
export { useShowHandicapOnBoard } from "@/entities/game/model/handicapOnBoard";
export { GameProvider } from "@/entities/game/model/provider";
export { useGame, useGamePosition, useLoadedKifuPath } from "@/entities/game/model/useGame";
export { editNotSavedNotice } from "@/entities/game/lib/editNotSavedNotice";
export { createKifuView } from "@/entities/game/lib/kifuView";
export type { KifuView, MainLineMove } from "@/entities/game/lib/kifuView";
export type { StreamRow } from "@/entities/game/lib/streamRows";
export type {
  BoardLine,
  GameContextType,
  GamePersistence,
  KifuLoadFailure,
  MoveGate,
  SelectedPosition,
  StandardMoveFormat,
  TrialState,
} from "@/entities/game/model/types";
export { originTurnOf, startsAtOrigin, trialRowTexts } from "@/entities/game/lib/trial";

export { createOutcomeJudge, judgeGameOutcome } from "@/entities/game/lib/gameOutcome";
export type { GameOutcome, GameOutcomeFailure } from "@/entities/game/lib/gameOutcome";
export { fromUsiMove, isPrefixOf, lineUsiMoves, toUsiMove } from "@/entities/game/lib/usiMove";
export { toIMoveMoveFormat } from "@/entities/game/lib/moveConverter";
export { colorToSide } from "@/entities/game/lib/ruleColor";
export { DEFAULT_GAME_RULES } from "@/entities/game/lib/gameRules";
export type { GameRules } from "@/entities/game/lib/gameRules";
