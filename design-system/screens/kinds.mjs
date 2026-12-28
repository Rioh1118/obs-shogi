/** `measureScreen` が返す種類のうち、文字の読み取り、ボタンの操作、ウィンドウの移動ができない違反と、キーボードの操作では名前が分からないボタン（`titleOnly`） */
export const BREAKS = ['outside', 'cut', 'squeezed', 'noReveal', 'overlap', 'touch', 'lost', 'offscreen', 'covered', 'clipped', 'dragDead', 'titleOnly'];

/** 形の規則の違反 */
export const SHAPES = ['nested', 'gradient', 'sideBar', 'unevenGap', 'smallPiece'];

/** 変更できない値（`design_system/tokens/locked.json`）の違反 */
export const LOCKED = ['contrast', 'tiny'];

export const ALL = [...BREAKS, ...SHAPES, ...LOCKED];

export const countOf = (result, kind) =>
  result.findings.filter((f) => f.kind === kind).reduce((n, f) => n + f.count, 0);
