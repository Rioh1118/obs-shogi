// 使用方法: node explorations/2026-12-31-hand-stand/wood.mjs --url <開発サーバーの URL> --out <出力先の絶対パス>
// 持ち駒を、いつも木の駒台（`hand.png`）に配置する。盤を広くする配置と課題局面の、駒台の形の案を撮影する。

import { arrange, EDITOR } from './editor.mjs';
import { shootStrips } from './shoot-strips.mjs';

const HAND = ':is(.game-board.game-board--stacked .hand-container--strip, .position-board__stand)';
const PIECE = ':is(.game-board.game-board--stacked .hand-container--strip .hand-stack, .position-board__piece)';
const COUNT = ':is(.game-board.game-board--stacked .hand-container--strip .hand-stack__count.hand-stack__count, .position-board__count)';
const SIDE = ':is(.game-board.game-board--stacked .game-board__hand, .position-board__side)';
const LOWER = ':is(.game-board.game-board--stacked .game-board__hand--bottomRight, .position-board__side:last-child)';

const WOOD = `
  ${HAND} {
    position: relative; border-radius: 3px; padding: 0;
    background: linear-gradient(rgba(21,24,25,.42), rgba(21,24,25,.42)), url("/src/assets/hand.png") center / cover;
  }
  ${HAND}::before { content: none; }
  .hand-container--strip.hand-container--drop::after { outline: 1px solid #e8e4da !important; outline-offset: -1px !important; }
  ${COUNT} { position: static; min-width: 0; padding: 0; background: none; line-height: 1; }
  .game-board--stacked .hand-header:not(.hand-header--turn), .position-board__who:not(:has(.position-board__turn)) { color: #a9acad; }
  .position-board__who:has(.position-board__turn) { font-weight: 600; }
  .game-board--stacked .hand-header__turn, .position-board__turn { color: #e8e4da; font-weight: 400; }
  .position-board__who { order: 0; padding: 0; text-align: left; }
  .game-board--stacked .stand-clock { padding: 0; border: 0; box-shadow: none !important; text-align: left; }
  .game-board--stacked .stand-clock::before { content: none !important; }
`;

// 名前を左の2つの筋に、駒台を右の7つの筋に合わせる
const NAME_W = 'max(calc(var(--board-w) * 0.2446), 12.8rem)';
const ROW = `
  ${SIDE} { display: grid; grid-template: "name hand" var(--strip) / ${NAME_W} minmax(0, 1fr); align-items: center; }
  .game-board.game-board--stacked .game-board__hand:has(.stand-clock) { grid-template: "name hand" max-content "aside hand" max-content / ${NAME_W} minmax(0, 1fr); align-content: center; }
  .game-board.game-board--stacked .game-board__hand:has(.stand-clock) .hand-header__name { -webkit-line-clamp: 1; }
  .game-board--stacked .game-board__hand .hand-header { justify-content: flex-start; padding: 0 0.8rem 0 0; column-gap: 0.8rem; }
  .game-board--stacked .game-board__aside { justify-self: start; }
  .position-board__turn { margin-left: 0.8rem; }
  ${HAND} { height: var(--strip); align-self: center; background-size: 100% 19.7rem; padding-right: calc(var(--board-w) * 0.0399); }
  ${HAND}, .game-board.game-board--stacked .hand-container--strip .hand-row { --cell: min(calc(var(--strip) - 0.8rem), var(--board-w) * 0.088); }
  .game-board.game-board--stacked .hand-container--strip .hand-row, .position-board__stand { display: flex; justify-content: flex-start; align-items: center; height: var(--strip); }
  ${PIECE} { flex: 0 0 calc(100% / 7); display: flex; justify-content: center; align-items: center; height: 100%; }
  :is(.game-board.game-board--stacked .hand-container--strip .hand-piece, .position-board__piece .piece) { flex: none; width: calc(var(--cell) * 0.86); }
  ${COUNT}:not(:empty) { width: 1.4rem; margin-right: -1.4rem; }
`;

// 盤の左右に、駒1枚の幅の駒台を配置する
const COLS = 'calc(var(--board-w) * 0.15)';
const COLUMN = `
  .workspace--wide-board {
    --wide-w: min((100vh - 3.8rem - 4rem - 1.6rem) / 1.10478, (100vw - var(--sidebar-w) - 36rem - 3.2rem - 2.4rem) / 1.3);
    grid-template-columns: calc(var(--wide-w) * 1.3 + 2.4rem + 3.2rem) minmax(0, 1fr) !important;
  }
  .sp-detail__body {
    --board-w: min((100cqh - 5.2rem - 2.4rem) / 1.10478, (100cqw - 28rem - 4.8rem) / 1.3) !important;
    grid-template-columns: calc(var(--board-w) * 1.3 + 2.4rem) minmax(0, 1fr) !important;
  }
  .game-board.game-board--stacked .game-board__cluster { --bw: var(--wide-w); grid-template-columns: ${COLS} var(--board-w) ${COLS}; column-gap: 1.2rem; align-content: center; }
  .position-board { width: max-content; grid-template-columns: ${COLS} var(--board-w) ${COLS}; column-gap: 1.2rem; }
  ${SIDE}, .game-board.game-board--stacked .game-board__hand:has(.stand-clock) { height: auto; display: flex; flex-direction: column; justify-content: flex-start; align-items: stretch; gap: 0.8rem; }
  ${LOWER}, .game-board.game-board--stacked .game-board__hand--bottomRight:has(.stand-clock) { justify-content: flex-end; }
  .position-board__side:first-child .position-board__who { order: 1; }
  .game-board--stacked .game-board__hand .hand-header { flex-direction: column; max-height: none; padding: 0; align-items: flex-start; }
  .game-board--stacked .game-board__hand .hand-header__name { -webkit-line-clamp: 5; }
  .game-board.game-board--stacked .game-board__hand .stand-clock { display: flex; flex-direction: column; align-items: flex-start; width: auto; }
  .position-board__turn { display: block; margin: 0; }
  ${HAND} { --cell: calc(var(--board-w) * 0.095); width: 100%; height: calc(var(--cell) * 7 + var(--board-w) * 0.036); padding: calc(var(--board-w) * 0.018) 0; display: block; }
  .game-board.game-board--stacked .hand-container--strip .hand-row, .position-board__stand { display: flex; flex-direction: column; justify-content: flex-start; align-items: stretch; }
  .game-board.game-board--stacked .hand-container--strip .hand-row { height: 100%; }
  :is(.game-board.game-board--stacked .game-board__hand--topLeft .hand-container--strip .hand-row, .position-board__side:first-child .position-board__stand) { flex-direction: column-reverse; }
  ${PIECE} { flex: 0 0 var(--cell); height: var(--cell); display: grid; grid-template-columns: calc(var(--board-w) * 0.022) calc(var(--cell) * 0.86) minmax(0, 1fr); align-items: center; }
  :is(.game-board.game-board--stacked .hand-container--strip .hand-piece, .position-board__piece .piece) { grid-column: 2; width: calc(var(--cell) * 0.86); height: var(--cell); }
  ${COUNT} { grid-column: 3; padding-left: 0.1rem; font-size: 1.3rem; }
`;

await shootStrips({
  title: '木の駒台の形',
  plans: [
    { id: 'row', name: '1 横長。名前の右に、盤の7筋から1筋に合わせた駒台', css: EDITOR + WOOD + ROW, setup: arrange },
    { id: 'column', name: '2 縦長。盤の左右に、駒1枚の幅の駒台', css: EDITOR + WOOD + COLUMN, setup: arrange, pad: 130 },
  ],
});
