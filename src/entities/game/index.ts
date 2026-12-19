export { GameProvider } from "@/entities/game/model/provider";
export { useGame, useGamePosition, useLoadedKifuPath } from "@/entities/game/model/useGame";
export { createKifuView } from "@/entities/game/lib/kifuView";
export type { MainLineMove } from "@/entities/game/lib/kifuView";
export type { StreamRow } from "@/entities/game/lib/streamRows";
export type {
  BoardLine,
  GameContextType,
  GamePersistence,
  MoveGate,
  SelectedPosition,
  StandardMoveFormat,
  TrialState,
} from "@/entities/game/model/types";
// 検討盤。呼び出し元は `widgets/trial-list`（行の表記）と `widgets/app-layout-header`（棋譜の手番）
export { originTurnOf, startsAtOrigin, trialRowTexts } from "@/entities/game/lib/trial";

// 終局の判定。呼び出し元は `features/game-ruling`（`createOutcomeJudge`）と
// `widgets/game-start`（`judgeGameOutcome`）。
//
// **載せるのは、スライスの外に呼び出し側が居るものだけ。**
// 毎手呼ぶ側は持ち回る `createOutcomeJudge` を使う。`judgeGameOutcome` は棋譜の開始局面から組み直すので、
// 毎手呼ぶと合計が手数の2乗で効く。開始のダイアログは、開いた局面を1回だけ見るのでこちらを使う。
// `GameOutcomeKind` / `JishogiRule` と `judgeDeclaration` も、呼ぶ側が現れるまで載せない
export { createOutcomeJudge, judgeGameOutcome } from "@/entities/game/lib/gameOutcome";
export type { GameOutcome, GameOutcomeFailure } from "@/entities/game/lib/gameOutcome";
// 盤の手を対局の境界へ出す USI の表記。呼び出し元は `features/game-move`（`isPrefixOf`・`toUsiMove`）、
// `features/game-record`（`fromUsiMove`）、`widgets/game-start`（`lineUsiMoves`）
export { fromUsiMove, isPrefixOf, lineUsiMoves, toUsiMove } from "@/entities/game/lib/usiMove";
// 対局の記録の棋譜へ手を足す形。呼び出し元は `features/game-record`
export { toIMoveMoveFormat } from "@/entities/game/lib/moveConverter";
export { colorToSide } from "@/entities/game/lib/ruleColor";
export { DEFAULT_GAME_RULES } from "@/entities/game/lib/gameRules";
export type { GameRules } from "@/entities/game/lib/gameRules";
