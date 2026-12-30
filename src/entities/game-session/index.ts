export { GameSessionProvider } from "@/entities/game-session/model/provider";
export { useGameSession } from "@/entities/game-session/model/useGameSession";
export type {
  DecidedMove,
  GameProgressView,
  GameRuling,
  GameSessionView,
  GameStartRequest,
  RulingAdapter,
  StartRefusal,
} from "@/entities/game-session/model/types";
export type { ClocksView, GameId, GameOverReason, Side } from "@/shared/api/wire.gen";
export { ALREADY_OVER } from "@/entities/game-session/api/tauri";
export {
  clockDisplay,
  formatClock,
  speakClock,
  tickIntervalMs,
  type ClockDisplay,
} from "@/entities/game-session/lib/clock";
export { useNow } from "@/entities/game-session/lib/useNow";
export { RULED_ENDING_LABELS } from "@/entities/game-session/lib/endingLabels";
export { isInGame } from "@/entities/game-session/lib/inGame";
export {
  oppositeSide,
  playerNameOf,
  sideGlyph,
  sideLabel,
  SIDES,
} from "@/entities/game-session/lib/side";
