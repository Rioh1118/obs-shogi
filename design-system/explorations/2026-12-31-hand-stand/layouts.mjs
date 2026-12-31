// 使用方法: node explorations/2026-12-31-hand-stand/layouts.mjs --url <開発サーバーの URL> --out <出力先の絶対パス>
// 面を表示しない1列の持ち駒について、駒と対局者の配置の案を、製品の画面に適用して撮影する。

import { shootStrips } from './shoot-strips.mjs';

const WHO = ':is(.pos-editor__who, .position-board__who)';
const TURN = ':is(.pos-editor__turn, .position-board__turn)';
const STAND = ':is(.pos-editor__stand, .position-board__stand)';
const LOWER = ':is(.pos-editor__stand-row, .position-board__side):last-child';
const PIECES_W = 'min(75.565%, 100% - 13.6rem)';

const COMMON = `
  .game-board--stacked .hand-header:not(.hand-header--turn), ${WHO}:not(:has(${TURN})) { color: #a9acad; }
  .game-board--stacked .hand-header--turn .hand-header__turn, ${WHO} ${TURN} { color: #e8e4da; font-weight: 600; }
  ${WHO}:has(${TURN}) { font-weight: 600; }
  ${['HI', 'KA', 'KI', 'GI', 'KY', 'KE', 'FU'].map((k, i) => `.pos-editor__stack[data-kind="${k}"] { order: ${i}; }`).join('\n')}
  :is(.pos-editor__stand--drop, .hand-container--strip.hand-container--drop)::before { background: #212525; border-radius: 3px; }
  :is(.pos-editor__stand--drop, .hand-container--strip.hand-container--drop)::after { outline: 1px solid #797e7f !important; outline-offset: -1px !important; }
  :is(.pos-editor__stack, .hand-stack) { z-index: 1; }
`;

// 先手の持ち駒を右下、後手の持ち駒を左上に配置する
const FACING = `
  .game-board--stacked .game-board__hand--bottomRight { grid-template: "name hand" minmax(0, 1fr) / minmax(0, 1fr) ${PIECES_W}; }
  .game-board--stacked .game-board__hand--bottomRight:has(.stand-clock) { grid-template: "name hand" max-content "aside hand" max-content / minmax(0, 1fr) ${PIECES_W}; }
  .game-board--stacked .game-board__hand--bottomRight .hand-header { justify-content: flex-start; padding: 0 0.8rem; }
  .game-board--stacked .game-board__hand--bottomRight .game-board__aside { justify-self: start; }
  .game-board__hand--bottomRight .hand-container--strip { padding: 0 calc(var(--board-w) * 0.03986) 0 0; }
  .game-board__hand--bottomRight .hand-container--strip .hand-row { justify-content: flex-end; }
  ${LOWER} { grid-template-columns: minmax(0, 1fr) ${PIECES_W} !important; }
  ${LOWER} ${WHO} { order: 0; text-align: left; padding: 0 0 0 0.8rem; }
  ${LOWER} ${STAND} { order: 1; padding: 0 calc(var(--board-w) * 0.03986) 0 0; justify-content: flex-end; }
`;

const GHOST = `[data-absent] { opacity: 0.16; filter: grayscale(1); pointer-events: none; }`;

const addAbsent = async () => {
  const { PIECE_IMAGES } = await import('/src/entities/position/model/pieceImages.ts');
  const kinds = [['HI', 'rook'], ['KA', 'bishop'], ['KI', 'gold'], ['GI', 'silver'], ['KY', 'lance'], ['KE', 'knight'], ['FU', 'pawn']];
  for (const stand of document.querySelectorAll('.hand-container--strip, .pos-editor__stand, .position-board__stand')) {
    const row = stand.querySelector('.hand-row') ?? stand;
    const cls = stand.matches('.pos-editor__stand') ? 'pos-editor__stack' : stand.matches('.position-board__stand') ? 'position-board__piece' : 'hand-stack';
    const lower = stand.closest('.game-board__hand--bottomRight, .pos-editor__stand-row:last-child, .position-board__side:last-child') !== null;
    const color = lower ? 0 : 1;
    kinds.forEach(([kind, name], order) => {
      const held = [...row.children].find((el) => el.querySelector(`[data-piece="${name}"]`));
      if (held) return void (held.style.order = order);
      const el = document.createElement('span');
      el.className = cls;
      el.dataset.absent = '';
      el.style.order = order;
      const inner = `<div class="piece piece__${name} ${lower ? 'sente' : 'gote'}"><img class="piece-image" src="${PIECE_IMAGES[color][kind]}"></div>`;
      el.innerHTML = cls === 'hand-stack' ? `<div class="hand-piece">${inner}</div>` : inner;
      row.append(el);
    });
  }
};
const removeAbsent = () => document.querySelectorAll('[data-absent]').forEach((el) => el.remove());

await shootStrips({
  title: '盤の上下の持ち駒の配置',
  plans: [
    { id: 'left', name: '1 左から並べる。名前は右', css: COMMON },
    { id: 'facing', name: '2 実際の駒台の位置（後手は左上、先手は右下）。名前は反対の端', css: COMMON + FACING },
    { id: 'fixed', name: '3 駒の種類ごとに位置を固定する。持っていない駒は薄く表示する', css: COMMON + GHOST, setup: addAbsent, teardown: removeAbsent },
    { id: 'both', name: '4 2と3の組み合わせ', css: COMMON + FACING + GHOST, setup: addAbsent, teardown: removeAbsent },
  ],
});
