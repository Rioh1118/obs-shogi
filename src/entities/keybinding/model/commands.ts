/**
 * 操作のレジストリ。利用者がキーで呼べる操作と、それぞれが属する受ける場所。
 *
 * 名前と ID の正本は `docs/spec/features/keybindings.md` の「レジストリと既定の割り当て」。
 */

/** 受ける場所。内側から並べる。`useKeybindingReceiver` はこの順に見て、最初にキーが合った場所だけで決める */
export const KEYBINDING_SCOPES = [
  "commentNote",
  "fileSearch",
  "kifuHeader",
  "positionNavigation",
  "positionSearch",
  "studyPositions",
  "studyPositionSave",
  "workspace",
  "app",
] as const;

/** 受ける場所。割り当てが効く範囲 */
export type KeybindingScope = (typeof KEYBINDING_SCOPES)[number];

/** 受ける場所の画面に出す名前。設定のタブの見出しと、記録のダイアログの知らせに出す */
export const SCOPE_NAMES: Record<KeybindingScope, string> = {
  app: "アプリ全体",
  workspace: "作業画面",
  commentNote: "コメントの付箋",
  fileSearch: "棋譜検索",
  kifuHeader: "棋譜の情報",
  positionNavigation: "局面ナビゲーション",
  positionSearch: "局面検索",
  studyPositions: "課題局面の一覧",
  studyPositionSave: "局面の保存",
};

/**
 * その場所の内側の受ける場所。内側が効いている間は、内側が先にキーを受ける（仕様の「受ける場所」の見る順）。
 * モーダルの場所は作業画面の内側ではない（モーダルが開くと作業画面は効かない）
 */
export function innerScopes(scope: KeybindingScope): KeybindingScope[] {
  if (scope === "app") return KEYBINDING_SCOPES.filter((s) => s !== "app");
  if (scope === "workspace") return ["commentNote"];
  return [];
}

/** その場所の外側の受ける場所。内側でキーを受けると、外側の同じキーはその場所の中で効かない */
export function outerScopes(scope: KeybindingScope): KeybindingScope[] {
  if (scope === "app") return [];
  if (scope === "commentNote") return ["workspace", "app"];
  return ["app"];
}

/** 要素を持たずに効く受ける場所。アプリ全体はいつも、作業画面は上にモーダルもメニューも無いとき */
export type PageScope = "app" | "workspace";

/** フォーカスがその要素の中にあるときに効く受ける場所。付箋とモーダル */
export type ElementScope = Exclude<KeybindingScope, PageScope>;

type CommandEntry = {
  /** 画面に出す名前 */
  name: string;
  scope: KeybindingScope;
  /** 押し続けた繰り返し（`repeat`）でも呼ぶか */
  repeats: boolean;
};

/** レジストリ。操作の ID から、名前・受ける場所・繰り返しを引く */
export const COMMANDS = {
  "guide.open": { name: "ガイドを開く", scope: "app", repeats: false },
  "window.minimize": { name: "ウィンドウを最小化", scope: "app", repeats: false },
  "window.zoom": { name: "ウィンドウを最大化", scope: "app", repeats: false },
  "window.close": { name: "ウィンドウを閉じる", scope: "app", repeats: false },
  "app.quit": { name: "終了", scope: "app", repeats: false },
  "kifu.start": { name: "最初に戻る", scope: "workspace", repeats: true },
  "kifu.previous": { name: "前の手", scope: "workspace", repeats: true },
  "kifu.next": { name: "次の手", scope: "workspace", repeats: true },
  "kifu.end": { name: "最後に進む", scope: "workspace", repeats: true },
  "fileSearch.open": { name: "棋譜検索を開く", scope: "workspace", repeats: false },
  "kifu.create": { name: "棋譜を作成", scope: "workspace", repeats: false },
  "settings.open": { name: "設定を開く", scope: "workspace", repeats: false },
  "sidebar.toggle": { name: "サイドバーを開く・閉じる", scope: "workspace", repeats: false },
  "studyPositions.open": { name: "課題局面の一覧を開く", scope: "workspace", repeats: false },
  "board.togglePov": { name: "視点を切り替える", scope: "workspace", repeats: false },
  "analysis.toggle": { name: "検討を開始・中断する", scope: "workspace", repeats: false },
  "mateSearch.toggle": { name: "詰み探索を開始・中止する", scope: "workspace", repeats: false },
  "positionNavigation.open": {
    name: "局面ナビゲーションを開く",
    scope: "workspace",
    repeats: false,
  },
  "positionSearch.open": { name: "局面検索を開く", scope: "workspace", repeats: false },
  "studyPositionSave.open": { name: "局面を保存する", scope: "workspace", repeats: false },
  "kifuHeader.open": { name: "棋譜の情報を編集", scope: "workspace", repeats: false },
  "game.start": { name: "対局を始める", scope: "workspace", repeats: false },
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
  "kifuHeader.save": { name: "保存する", scope: "kifuHeader", repeats: false },
} as const satisfies Record<string, CommandEntry>;

/** 操作の ID */
export type CommandId = keyof typeof COMMANDS;

/** その受ける場所に属する操作の ID */
export type CommandIdIn<S extends KeybindingScope> = {
  [Id in CommandId]: (typeof COMMANDS)[Id]["scope"] extends S ? Id : never;
}[CommandId];
