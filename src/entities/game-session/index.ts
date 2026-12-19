/**
 * 走っている対局。`entities/game` が棋譜を読む状態を持つのに対し、ここは対局の進行を持つ。
 *
 * 手番、時計、エンジンの権威は Rust で、こちらは指し手列と裁定の返却を持つ。
 * 表は `docs/state-transitions/game-session.md`。
 *
 * 裁定の判定は持たず、`RulingAdapter` を注入で受ける。判定は `entities/game` にあるが、
 * あちらが `Side` をここから読むので、読み返すと互いを読み合う組ができる。
 *
 * Rust は手数の上限でも `rule` の `over` を出す。`endGameByRule` を呼んでいなくても届く。
 *
 * 生の Tauri コマンドは載せない。`closeGame` を直に呼ぶと Rust の `GameManager` から消えるのに
 * 進行の記録が残り、`start` が断り続ける。
 *
 * 公開するのは、いま呼び出し側が読んでいるものだけにする（`docs/spec/features/game-play.md`）。
 * 対局の画面を戻すときに、要るものを呼び出し側と一緒に載せる。
 */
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
export type {
  ClocksView,
  GameId,
  GameOverReason,
  Side,
} from "@/entities/game-session/api/rust-types";
// 投了・中断と終局が競ったときの断り。故障ではなく、結末は `over` が運ぶ。読み手は対局の記号
export { ALREADY_OVER } from "@/entities/game-session/api/tauri";
// 対局の時計の表示（`design-system/design_system/components/clock.md`）。読み手は駒台の脇の時計と対局のタブ
export {
  clockDisplay,
  formatClock,
  speakClock,
  tickIntervalMs,
  type ClockDisplay,
} from "@/entities/game-session/lib/clock";
export { useNow } from "@/entities/game-session/lib/useNow";
export { sideGlyph, sideLabel } from "@/entities/game-session/lib/side";
