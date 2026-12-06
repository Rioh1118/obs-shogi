/**
 * 操作のレジストリ。利用者がキーで呼べる操作と、それぞれが属する受ける場所。
 *
 * 名前と ID の正本は `docs/spec/features/keybindings.md` の「レジストリと既定の割り当て」。
 */

/** 受ける場所。内側から並べる。`useKeybindingReceiver` はこの順に見て、最初にキーが合った場所だけで決める */
export const KEYBINDING_SCOPES = [
  "commentNote",
  "fileSearch",
  "positionNavigation",
  "positionSearch",
  "studyPositions",
  "studyPositionSave",
  "workspace",
] as const;

/** 受ける場所。割り当てが効く範囲 */
export type KeybindingScope = (typeof KEYBINDING_SCOPES)[number];

/** フォーカスがその要素の中にあるときに効く受ける場所。付箋とモーダル */
export type ElementScope = Exclude<KeybindingScope, "workspace">;

type CommandEntry = {
  /** 画面に出す名前 */
  name: string;
  scope: KeybindingScope;
  /** 押し続けた繰り返し（`repeat`）でも呼ぶか */
  repeats: boolean;
};

/** レジストリ。操作の ID から、名前・受ける場所・繰り返しを引く */
export const COMMANDS = {
  "kifu.start": { name: "最初に戻る", scope: "workspace", repeats: true },
  "kifu.previous": { name: "前の手", scope: "workspace", repeats: true },
  "kifu.next": { name: "次の手", scope: "workspace", repeats: true },
  "kifu.end": { name: "最後に進む", scope: "workspace", repeats: true },
  "fileSearch.open": { name: "棋譜検索を開く", scope: "workspace", repeats: false },
  "commentNote.close": { name: "付箋を閉じる", scope: "commentNote", repeats: false },
  "fileSearch.selectNext": { name: "次の行へ", scope: "fileSearch", repeats: true },
  "fileSearch.selectPrevious": { name: "前の行へ", scope: "fileSearch", repeats: true },
  "positionNavigation.forward": {
    name: "選んでいる候補へ進む",
    scope: "positionNavigation",
    repeats: true,
  },
  "positionNavigation.back": { name: "1手戻る", scope: "positionNavigation", repeats: true },
  "positionNavigation.nextCandidate": {
    name: "候補を下へ",
    scope: "positionNavigation",
    repeats: true,
  },
  "positionNavigation.previousCandidate": {
    name: "候補を上へ",
    scope: "positionNavigation",
    repeats: true,
  },
  "positionSearch.nextHit": { name: "次のヒットへ", scope: "positionSearch", repeats: true },
  "positionSearch.previousHit": { name: "前のヒットへ", scope: "positionSearch", repeats: true },
  "studyPositions.next": { name: "次の局面", scope: "studyPositions", repeats: true },
  "studyPositions.previous": { name: "前の局面", scope: "studyPositions", repeats: true },
  "studyPositions.searchPosition": {
    name: "その局面で局面検索を開く",
    scope: "studyPositions",
    repeats: false,
  },
  "studyPositions.edit": { name: "その局面の編集を開く", scope: "studyPositions", repeats: false },
  "studyPositionSave.save": { name: "保存する", scope: "studyPositionSave", repeats: false },
} as const satisfies Record<string, CommandEntry>;

/** 操作の ID */
export type CommandId = keyof typeof COMMANDS;

/** その受ける場所に属する操作の ID */
export type CommandIdIn<S extends KeybindingScope> = {
  [Id in CommandId]: (typeof COMMANDS)[Id]["scope"] extends S ? Id : never;
}[CommandId];
