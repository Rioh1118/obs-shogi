import {
  isMateSearchRunning,
  type MateSearchAvailability,
  type MateSearchState,
} from "@/entities/mate-search";

/** 詰み探索を開始または中止できる場合に true を返す。中止を送った後は、完了するまで false を返す。 */
export function canToggleMateSearch(
  state: MateSearchState,
  availability: MateSearchAvailability,
  currentSfen: string | null,
): boolean {
  if (isMateSearchRunning(state)) return !("stopping" in state && state.stopping);
  return availability === "ready" && !!currentSfen;
}
