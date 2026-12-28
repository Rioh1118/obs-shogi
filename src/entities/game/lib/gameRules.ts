export type JishogiRule = "none" | "general24" | "general27" | "try";

/**
 * フロントエンドが裁定に使用する終局の規則。Rust に渡す `GameSettings` には含まない。
 *
 * - `jishogiRule`: 持将棋の規則。`try` だけが、条件を満たした時点で終局になる。
 *   `general24`（24点法）と `general27`（27点法）は宣言の規則なので、条件を満たしただけでは
 *   終局にならない
 * - `maxMoves`: 引き分けにする手数。棋譜の開始局面からの指し手を数えるので、`GameSettings` の
 *   `initialMoves` を含む。0、負の値、`NaN` は、上限がないことを表す
 */
export type GameRules = {
  jishogiRule: JishogiRule;
  maxMoves: number;
};

export const DEFAULT_GAME_RULES: GameRules = {
  jishogiRule: "general27",
  maxMoves: 1000,
};
