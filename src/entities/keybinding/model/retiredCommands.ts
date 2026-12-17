/**
 * アプリから消した操作の ID。前の版の利用者が `keybindings.json` に書いた件を、この版で増えた操作の件
 * （「知らない操作」）と分けて数え、「ファイルから削除」で消せるようにする（仕様の「ファイル」の「消した操作」）。
 *
 * 操作を消すときは、レジストリから外した ID をここへ足す。一度足した ID は外さない（古いファイルはいつまでも残る）
 */
const RETIRED_COMMANDS: readonly string[] = [
  "positionNavigation.open",
  "positionNavigation.forward",
  "positionNavigation.back",
  "positionNavigation.nextCandidate",
  "positionNavigation.previousCandidate",
];

/** 消した操作か。`-` を外した ID で聞く */
export function isRetiredCommand(id: string): boolean {
  return RETIRED_COMMANDS.includes(id);
}
