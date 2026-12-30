export const KEYBINDING_SCOPES = [
  "commentNote",
  "fileSearch",
  "kifuHeader",
  "positionSearch",
  "studyPositionSave",
  "studyPositions",
  "workspace",
  "app",
] as const;

export type KeybindingScope = (typeof KEYBINDING_SCOPES)[number];

export const SCOPE_NAMES: Record<KeybindingScope, string> = {
  app: "アプリ全体",
  workspace: "作業画面",
  commentNote: "コメントの付箋",
  fileSearch: "棋譜検索",
  kifuHeader: "棋譜の情報",
  positionSearch: "局面検索",
  studyPositions: "課題局面の一覧",
  studyPositionSave: "局面の保存",
};

/** `scope` より先にキーを受け付ける、内側の範囲を返す */
export function innerScopes(scope: KeybindingScope): KeybindingScope[] {
  if (scope === "app") return KEYBINDING_SCOPES.filter((s) => s !== "app");
  if (scope === "workspace") return ["commentNote", "positionSearch"];
  if (scope === "studyPositions") return ["studyPositionSave"];
  return [];
}

/** `scope` が有効な間に、`scope` の後にキーを受け付ける、外側の範囲を返す */
export function outerScopes(scope: KeybindingScope): KeybindingScope[] {
  if (scope === "app") return [];
  if (scope === "commentNote" || scope === "positionSearch") return ["workspace", "app"];
  if (scope === "studyPositionSave") return ["studyPositions", "app"];
  return ["app"];
}

export type PageScope = "app" | "workspace";

export type ElementScope = Exclude<KeybindingScope, PageScope>;

type CommandEntry = {
  name: string;
  scope: KeybindingScope;
  repeats: boolean;
};

/** 操作のレジストリ。`repeats` は、キーを押し続けた繰り返しの入力でも、操作を実行することを示す */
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
  "positionSearch.open": { name: "局面検索を開く", scope: "workspace", repeats: false },
  "studyPositionSave.open": { name: "局面を保存する", scope: "workspace", repeats: false },
  "kifuHeader.open": { name: "棋譜の情報を編集", scope: "workspace", repeats: false },
  "game.start": { name: "対局を始める", scope: "workspace", repeats: false },
  "trial.enter": { name: "検討盤に入る", scope: "workspace", repeats: false },
  "trial.passTurn": { name: "手番を渡す", scope: "workspace", repeats: false },
  "trial.rearrange": { name: "局面を編集", scope: "workspace", repeats: false },
  "trial.exit": { name: "棋譜盤に戻る", scope: "workspace", repeats: false },
  "commentNote.close": { name: "付箋を閉じる", scope: "commentNote", repeats: false },
  "fileSearch.selectNext": { name: "次の行へ", scope: "fileSearch", repeats: true },
  "fileSearch.selectPrevious": { name: "前の行へ", scope: "fileSearch", repeats: true },
  "positionSearch.nextHit": { name: "次のヒットへ", scope: "positionSearch", repeats: true },
  "positionSearch.previousHit": { name: "前のヒットへ", scope: "positionSearch", repeats: true },
  "studyPositions.next": { name: "次の局面", scope: "studyPositions", repeats: true },
  "studyPositions.previous": { name: "前の局面", scope: "studyPositions", repeats: true },
  "studyPositions.searchPosition": {
    name: "局面がある棋譜をすべて表示",
    scope: "studyPositions",
    repeats: false,
  },
  "studyPositions.edit": { name: "その局面の編集を開く", scope: "studyPositions", repeats: false },
  "studyPositionSave.save": { name: "保存する", scope: "studyPositionSave", repeats: false },
  "kifuHeader.save": { name: "保存する", scope: "kifuHeader", repeats: false },
} as const satisfies Record<string, CommandEntry>;

export type CommandId = keyof typeof COMMANDS;

export type CommandIdIn<S extends KeybindingScope> = {
  [Id in CommandId]: (typeof COMMANDS)[Id]["scope"] extends S ? Id : never;
}[CommandId];
