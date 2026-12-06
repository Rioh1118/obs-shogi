import {
  isMateSearchRunning,
  type MateSearchAvailability,
  type MateSearchState,
} from "@/entities/mate-search";

/**
 * 詰み探索のボタンを押せるか。走っている間は中止を頼むまで、走っていなければ使うプリセットがあり局面があるとき。
 * ボタンの `disabled` と、レジストリの「詰み探索を開始・中止する」が同じものを読む
 */
export function canToggleMateSearch(
  state: MateSearchState,
  availability: MateSearchAvailability,
  currentSfen: string | null,
): boolean {
  if (isMateSearchRunning(state)) return !("stopping" in state && state.stopping);
  return availability === "ready" && !!currentSfen;
}
