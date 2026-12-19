/**
 * 開始のダイアログ「対局を始める」（`docs/spec/features/game-play.md` の「開始のダイアログ」）。
 *
 * 記録の書き手（`features/game-record`）と進行・盤・ツリー・プリセット・設定・検討を束ねるので、
 * features ではなくここに置く。features に置くと、features 同士の import が1組増える。
 */
export { default as GameStartModal } from "@/widgets/game-start/ui/GameStartModal";
