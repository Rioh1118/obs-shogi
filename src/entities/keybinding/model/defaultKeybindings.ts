import type { CommandId } from "./commands";
import { parseKeySequence, type KeySequence } from "../lib/keySequence";
import type { Platform } from "@/shared/lib/platform";

type DefaultRow = { command: CommandId } & Record<Platform, readonly string[]> & {
    /**
     * macOS のメニューの項目が受けるキー（表の「メニュー」）。`useKeybindingReceiver` は受けず、変えられない。
     * メニューの項目の右に出すキーに使う
     */
    macosMenu?: string;
  };

/**
 * 既定の割り当て。レジストリの操作ごとに1行、OS ごとのキーをファイルに書く形で持つ。
 *
 * 正本は `docs/spec/features/keybindings.md` の「レジストリと既定の割り当て」の表。
 * 「（固定）」のキーは部品が受けるので、ここには載せない。「（メニュー）」のキーは `macosMenu` に置く
 */
export const DEFAULT_KEYBINDINGS: readonly DefaultRow[] = [
  { command: "guide.open", macos: ["mod+shift+/"], windows: ["f1"], linux: ["f1"] },
  { command: "window.minimize", macos: [], windows: [], linux: [], macosMenu: "mod+m" },
  { command: "window.zoom", macos: [], windows: [], linux: [] },
  { command: "window.close", macos: [], windows: [], linux: [] },
  { command: "app.quit", macos: [], windows: [], linux: ["mod+q"], macosMenu: "mod+q" },
  { command: "kifu.start", macos: ["home"], windows: ["home"], linux: ["home"] },
  { command: "kifu.previous", macos: ["left"], windows: ["left"], linux: ["left"] },
  { command: "kifu.next", macos: ["right"], windows: ["right"], linux: ["right"] },
  { command: "kifu.end", macos: ["end"], windows: ["end"], linux: ["end"] },
  {
    command: "fileSearch.open",
    macos: ["shift shift", "mod+o"],
    windows: ["shift shift", "mod+o"],
    linux: ["shift shift", "mod+o"],
  },
  { command: "kifu.create", macos: ["mod+n"], windows: ["mod+n"], linux: ["mod+n"] },
  { command: "settings.open", macos: ["mod+,"], windows: ["mod+,"], linux: ["mod+,"] },
  { command: "sidebar.toggle", macos: ["mod+ctrl+s"], windows: [], linux: [] },
  { command: "studyPositions.open", macos: [], windows: [], linux: [] },
  { command: "board.togglePov", macos: ["mod+t"], windows: ["mod+t"], linux: ["mod+t"] },
  { command: "analysis.toggle", macos: ["mod+r"], windows: ["mod+r"], linux: ["mod+r"] },
  { command: "mateSearch.toggle", macos: [], windows: [], linux: [] },
  { command: "positionNavigation.open", macos: [], windows: [], linux: [] },
  { command: "positionSearch.open", macos: [], windows: [], linux: [] },
  { command: "studyPositionSave.open", macos: [], windows: [], linux: [] },
  { command: "kifuHeader.open", macos: [], windows: [], linux: [] },
  { command: "game.start", macos: [], windows: [], linux: [] },
  {
    command: "commentNote.close",
    macos: ["mod+enter"],
    windows: ["mod+enter"],
    linux: ["mod+enter"],
  },
  { command: "fileSearch.selectNext", macos: ["ctrl+n"], windows: [], linux: [] },
  { command: "fileSearch.selectPrevious", macos: ["ctrl+p"], windows: [], linux: [] },
  { command: "positionNavigation.forward", macos: ["l"], windows: ["l"], linux: ["l"] },
  { command: "positionNavigation.back", macos: ["h"], windows: ["h"], linux: ["h"] },
  { command: "positionNavigation.nextCandidate", macos: ["j"], windows: ["j"], linux: ["j"] },
  { command: "positionNavigation.previousCandidate", macos: ["k"], windows: ["k"], linux: ["k"] },
  { command: "positionSearch.nextHit", macos: ["j"], windows: ["j"], linux: ["j"] },
  { command: "positionSearch.previousHit", macos: ["k"], windows: ["k"], linux: ["k"] },
  { command: "studyPositions.next", macos: ["j"], windows: ["j"], linux: ["j"] },
  { command: "studyPositions.previous", macos: ["k"], windows: ["k"], linux: ["k"] },
  { command: "studyPositions.searchPosition", macos: ["s"], windows: ["s"], linux: ["s"] },
  { command: "studyPositions.edit", macos: ["e"], windows: ["e"], linux: ["e"] },
  {
    command: "studyPositionSave.save",
    macos: ["mod+enter"],
    windows: ["mod+enter"],
    linux: ["mod+enter"],
  },
  {
    command: "kifuHeader.save",
    macos: ["mod+enter"],
    windows: ["mod+enter"],
    linux: ["mod+enter"],
  },
];

/** 1つの操作を1つのキーに結ぶ組 */
export type Keybinding = { command: CommandId; sequence: KeySequence };

/** その OS の既定の割り当て。読めないキーは捨てずに投げる（既定の表の誤りなので、起動で気づく） */
export function defaultKeybindingsFor(platform: Platform): Keybinding[] {
  return DEFAULT_KEYBINDINGS.flatMap((row) =>
    row[platform].map((text) => {
      const sequence = parseKeySequence(text, platform);
      if (!sequence)
        throw new Error(`DEFAULT_KEYBINDINGS の ${row.command} のキー「${text}」を読めない`);
      return { command: row.command, sequence };
    }),
  );
}
