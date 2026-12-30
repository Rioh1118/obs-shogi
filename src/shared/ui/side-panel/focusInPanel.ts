const NAME = "data-side-panel";

export const sidePanelMarker = { [NAME]: "true" } as const;

const HOLDS = "data-holds-workspace";

export const holdsWorkspaceMarker = { [HOLDS]: "true" } as const;

/** 開いている間、作業画面を操作できなくするパネルに一致するセレクタ */
export const HOLDS_WORKSPACE_SELECTOR = `[${HOLDS}]`;

/**
 * `element` にフォーカスを移動してよいかどうかを返す。
 *
 * 作業画面の隣のパネルの中の要素は、フォーカスがパネルの中にある場合だけ真を返す。パネルを開いたまま、
 * 盤の操作と文字の入力ができるので、パネルの更新で、外のフォーカスを移動させないためである。
 */
export function mayTakeFocus(element: HTMLElement): boolean {
  const panel = element.closest(`[${NAME}]`);
  return panel === null || panel.contains(document.activeElement);
}
