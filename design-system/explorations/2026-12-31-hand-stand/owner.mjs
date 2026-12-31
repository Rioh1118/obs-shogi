// 使用方法: node explorations/2026-12-31-hand-stand/owner.mjs --url <開発サーバーの URL> --out <出力先の絶対パス>
// 持ち駒を、駒箱（対局から外した駒の置き場）と混同しない配置の案を、製品の画面に適用して撮影する。
// 局面の編集は盤の左右の駒台、盤を広くする配置と課題局面は、対局者の名前に続けて持ち駒を表示する行にする。

import { EDITOR } from './editor.mjs';
import { shootStrips } from './shoot-strips.mjs';

const KINDS = [['rook', '飛'], ['bishop', '角'], ['gold', '金'], ['silver', '銀'], ['lance', '香'], ['knight', '桂'], ['pawn', '歩']];
const NAME_W = 'max(calc(var(--board-w) * 0.2446), 12.8rem)';
const ROW = `
  .game-board--stacked .game-board__hand, .game-board--stacked .game-board__hand:has(.stand-clock), .position-board__side {
    display: grid; grid-template: "name hand aside" var(--strip) / ${NAME_W} minmax(0, 1fr) auto; align-items: center; align-content: center;
  }
  .game-board--stacked .game-board__hand .hand-header { justify-content: flex-start; padding: 0 0.8rem 0 0; column-gap: 0.8rem; }
  .game-board--stacked .game-board__hand .hand-header__name { -webkit-line-clamp: 2 !important; }
  .game-board--stacked .game-board__hand:has(.stand-clock) { grid-template: "name hand" max-content "aside hand" max-content / ${NAME_W} minmax(0, 1fr); }
  .game-board--stacked .game-board__hand:has(.stand-clock) .hand-container--strip { align-self: center; }
  .game-board--stacked .game-board__hand:has(.stand-clock) .hand-header__name { -webkit-line-clamp: 1 !important; }
  .game-board--stacked .game-board__aside { justify-self: start; }
  .game-board--stacked .game-board__aside .stand-clock { padding: 0; border: 0; text-align: left; }
  .game-board--stacked .stand-clock::before { content: none !important; }
  .game-board--stacked .stand-clock { box-shadow: none !important; }
  .position-board__who { order: 0; text-align: left; padding: 0; }
  .game-board--stacked .hand-header:not(.hand-header--turn), .position-board__who:not(:has(.position-board__turn)) { color: #a9acad; }
  .position-board__who:has(.position-board__turn) { font-weight: 600; }
  .game-board--stacked .hand-header__turn, .position-board__turn { color: #e8e4da; font-weight: 400; margin-left: 0; }
  .position-board__turn { margin-left: 0.8rem; }
  .game-board .hand-container--strip, .position-board__stand { padding: 0; }
  .game-board .hand-container--strip .hand-row, .position-board__stand { justify-content: flex-start; }
`;

const TEXT = `
  .game-board .hand-container--strip, .position-board__stand { display: flex; align-items: center; }
  .game-board .hand-container--strip::before, .position-board__stand::before {
    content: "持ち駒"; position: static; flex: none; margin-right: 0.8rem; background: none; color: #a9acad; font-size: 1.3rem;
  }
  .hand-container--strip:not(:has(.hand-stack))::after, .position-board__stand:not(:has(.position-board__piece))::after {
    content: "なし"; position: static; color: #a9acad; font-size: 1.3rem;
  }
  .hand-container--strip .hand-stack:has(.hand-piece--selected) { background: #212525; box-shadow: inset 0 -2px #e8e4da; }
  .hand-container--strip .hand-stack, .position-board__piece {
    flex: none; display: flex; align-items: baseline; height: auto; padding: 0.6rem calc(var(--board-w) * 0.008);
    font: 600 2rem/2.8rem 'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', serif; color: #e8e4da;
  }
  .hand-container--strip .hand-piece, .position-board__piece .piece { display: none; }
  .hand-container--strip .hand-stack__count:not(:empty), .position-board__count {
    position: static; min-width: 0; padding: 0; background: none; font: inherit; font-size: 1.6rem; line-height: inherit; color: inherit;
  }
  ${KINDS.map(([name, char]) => `:is(.hand-container--strip .hand-stack, .position-board__piece):has([data-piece="${name}"])::before { content: "${char}"; }`).join('\n')}
`;

// 検討盤で局面を編集している間は、持ち駒の場所を、駒を置ける駒台として表示する
const HAND = '.game-board .hand-container--strip[data-editing]';
const BOX = `
  ${HAND} { position: relative; height: calc(var(--strip) - 0.4rem); padding: 0 1.2rem; border-radius: 3px; cursor: pointer; }
  ${HAND}.hand-container--drop::after { content: ""; position: absolute; inset: 0; border-radius: 3px; outline: 1px solid #e8e4da !important; outline-offset: -1px !important; }
  .game-board__hand:has([data-editing]) { grid-template-columns: ${NAME_W} minmax(0, 1fr) !important; }
`;
const WOOD = BOX + `
  ${HAND} { background: linear-gradient(rgba(21,24,25,.42), rgba(21,24,25,.42)), url("/src/assets/hand.png") center / 100% 19.7rem; }
  ${HAND}::before { content: none; }
  ${HAND}:not(:has(.hand-stack))::after { content: ""; }
  ${HAND} { --cell: calc(var(--strip) - 0.8rem); }
  ${HAND} .hand-stack { padding: 0; align-items: center; font: inherit; }
  ${HAND} .hand-stack.hand-stack::before { content: none; }
  ${HAND} .hand-piece { display: flex; width: calc(var(--cell) * 0.9); height: var(--cell); }
  ${HAND} .hand-row { gap: 0.4rem; }
`;
const PLAIN = BOX + `
  ${HAND} { background: #212525; }
`;

const toKanji = () => {
  const d = '〇一二三四五六七八九';
  for (const el of document.querySelectorAll('.hand-stack__count, .position-board__count')) {
    const n = Number(el.textContent);
    if (!n) continue;
    el.dataset.was = el.textContent;
    el.textContent = n < 10 ? d[n] : `十${n > 10 ? d[n - 10] : ''}`;
  }
};
const toNumber = () => document.querySelectorAll('[data-was]').forEach((el) => (el.textContent = el.dataset.was));

await shootStrips({
  title: '持ち駒の表示',
  plans: [
    { id: 'wood', name: '編集中は、木の駒台に変わり、駒を並べる', css: EDITOR + ROW + TEXT + WOOD, setup: toKanji, teardown: toNumber },
    { id: 'plain', name: '編集中は、文字のまま、面を表示する', css: EDITOR + ROW + TEXT + PLAIN, setup: toKanji, teardown: toNumber },
  ],
});
