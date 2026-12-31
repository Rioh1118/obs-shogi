// 使用方法: node explorations/2026-12-31-hand-stand/surfaces.mjs --url <開発サーバーの URL> --out <出力先の絶対パス>
// 盤の上下の駒台を、暗い木の画像を使用しないで表示する案を、製品の画面に適用して撮影する。

import { shootStrips } from './shoot-strips.mjs';

const ROWS = ':is(.pos-editor__stand-row, .position-board__side)';
const WHO = ':is(.pos-editor__who, .position-board__who)';
const STAND = ':is(.pos-editor__stand, .position-board__stand)';
const PIECE = ':is(.pos-editor__stack, .position-board__piece)';
const COUNT = ':is(.pos-editor__count, .position-board__count)';
const WOOD = ':is(.hand-container--strip, .pos-editor__stand, .position-board__stand)::before';

const NAME_RIGHT = `
  .game-board--stacked .game-board__hand { padding: 0 0.8rem 0 0; grid-template: "hand name" 1fr / var(--part) minmax(0, 1fr); }
  .game-board--stacked .game-board__hand:has(.stand-clock) { grid-template: "hand name" max-content "hand aside" max-content / var(--part) minmax(0, 1fr); }
  .game-board--stacked .hand-header { justify-content: flex-end; }
  .game-board--stacked .game-board__aside { justify-self: end; }
  .game-board--stacked .stand-clock { padding-right: 0; }
  ${ROWS} { padding: 0 0.8rem 0 0 !important; grid-template-columns: var(--part) minmax(0, 1fr) !important; }
  ${WHO} { order: 2; text-align: right; }
`;

// 駒を、盤の筋の中央にそろえる。狭いウィンドウでは、名前と時計の幅を確保するために、間隔を狭くする
const ON_FILES = `
  :root { --part: 75.565%; }
  @media (max-width: 1200px) { :root { --part: 68%; } }
  .hand-container--strip { padding: 0 0 0 calc(var(--bw) * 0.03986); }
  ${STAND} { padding: 0 0 0 calc(var(--board-w) * 0.03986) !important; }
  .game-board--stacked .hand-stack { justify-content: center; }
  .game-board--stacked .hand-container--strip .hand-stack__count:not(:empty) { left: calc(50% + var(--cell) * 0.16); }
  ${PIECE} { display: flex; justify-content: center; }
  ${COUNT} { left: calc(50% + var(--cell) * 0.16) !important; }
`;

const LARGE_PIECES = `
  .hand-container--strip { --cell: min(var(--strip), calc(var(--bw) * 0.102)); }
  .pos-editor__table, .position-board { --cell: min(var(--strip), calc(var(--board-w) * 0.102)) !important; }
`;

const NEW = `${NAME_RIGHT}${ON_FILES}${LARGE_PIECES}`;

const PLANS = [
  { id: 'wood', name: '木の画像（前回のイ）', css: `:root { --part: 65%; }${NAME_RIGHT} .hand-container--strip, ${STAND} { padding-left: 0.4rem !important; }` },
  { id: 'bare', name: 'A 面をなくして、駒だけを置く', css: `${NEW} ${WOOD} { background: none; }` },
  { id: 'flat', name: 'B 無地の面', css: `${NEW} ${WOOD} { background: #212525; opacity: 1; }` },
  {
    id: 'board',
    name: 'C 盤と同じ明るい木',
    css: `${NEW}
      ${WOOD} { background: url(/src/assets/board.jpg) center top / 100% auto; opacity: 1; border-radius: 0; }
      .game-board--stacked .game-board__hand :is(.hand-header, .stand-clock), .game-board--stacked .game-board__hand :is(.hand-header, .stand-clock) *, ${WHO}, ${WHO} * { color: #1a1208; }
    `,
  },
];

await shootStrips({ title: '駒台の面の案', plans: PLANS });
