import type { UpdaterStatus } from "@/entities/updater/model/types";

const ACCEPTS_MANUAL_CHECK: Record<UpdaterStatus["phase"], boolean> = {
  idle: true,
  checking: false,
  available: true,
  downloading: false,
  awaitingExit: false,
  installing: false,
  ready: false,
  error: true,
};

/**
 * 「更新を確認」を実行できる状態であるかを返す。確認中と、取得を開始してから再起動するまでの間は
 * `false` を返す。取得または適用に失敗した場合は `true` に戻る。
 */
export function acceptsManualCheck(status: UpdaterStatus): boolean {
  return ACCEPTS_MANUAL_CHECK[status.phase];
}
