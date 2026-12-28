const RETIRED_COMMANDS: readonly string[] = [
  "positionNavigation.open",
  "positionNavigation.forward",
  "positionNavigation.back",
  "positionNavigation.nextCandidate",
  "positionNavigation.previousCandidate",
];

/** アプリから削除した操作の ID の場合に真を返す。`id` には、先頭の `-` を除いた値を渡す */
export function isRetiredCommand(id: string): boolean {
  return RETIRED_COMMANDS.includes(id);
}
