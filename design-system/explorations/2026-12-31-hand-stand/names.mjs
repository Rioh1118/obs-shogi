// 使用方法: node explorations/2026-12-31-hand-stand/names.mjs --url <開発サーバーの URL> --out <出力先の絶対パス>
// 盤と同じ幅の駒台で、名前の位置だけが異なる案を、製品の画面に適用して撮影する。
// 盤の余白に名前を表示する案は、時計を表示する場所がなく、小さいウィンドウで文字が盤の枠に重なるので、除外した。

import { shootStrips } from './shoot-strips.mjs';

const STACK = ':is(.hand-container--strip .hand-stack, .pos-editor__stack, .position-board__piece) { flex-basis: calc(65% / 7) !important; }';
const ROWS = ':is(.pos-editor__stand-row, .position-board__side)';
const WHO = ':is(.pos-editor__who, .position-board__who)';
const STAND = ':is(.pos-editor__stand, .position-board__stand)';

const PLANS = [
  { id: 'left', name: 'ア 駒台の左（今の実装）', css: '' },
  {
    id: 'right',
    name: 'イ 駒台の右端。駒は左端から並べる',
    css: `
      .game-board--stacked .game-board__hand { padding: 0 0.8rem 0 0.4rem; grid-template: "hand name" 1fr / 65% minmax(0, 1fr); }
      .game-board--stacked .game-board__hand:has(.stand-clock) { grid-template: "hand name" max-content "hand aside" max-content / 65% minmax(0, 1fr); }
      .game-board--stacked .hand-header { justify-content: flex-end; }
      .game-board--stacked .game-board__aside { justify-self: end; }
      ${ROWS} { padding: 0 0.8rem 0 0.4rem !important; grid-template-columns: 65% minmax(0, 1fr) !important; }
      ${WHO} { order: 2; text-align: right; }
    `,
  },
  {
    id: 'outside',
    name: 'ウ 駒台の外側の、専用の行',
    shrink: '4.4rem',
    css: `${STACK}
      .game-board--stacked .game-board__cluster { --bw: min(100cqw - 3.2rem, (100cqh - 2 * (var(--strip) + 2.2rem) - 1.2rem) / 1.10478); }
      .game-board--stacked .game-board__hand { padding: 0; height: calc(var(--strip) + 2.2rem); grid-template: "name aside" 2.2rem "hand hand" var(--strip) / minmax(0, 1fr) auto !important; }
      .game-board--stacked .game-board__hand--bottomRight { grid-template: "hand hand" var(--strip) "name aside" 2.2rem / minmax(0, 1fr) auto !important; }
      .game-board--stacked .hand-container { position: relative; padding-left: 0.4rem; }
      .game-board--stacked .hand-header { max-height: 2.2rem; }
      .game-board--stacked .game-board__hand .hand-header__name { -webkit-line-clamp: 1; line-clamp: 1; }
      ${ROWS} { padding: 0 !important; grid-template: 2.2rem var(--strip) / 1fr !important; }
      ${ROWS}:last-child { grid-template: var(--strip) 2.2rem / 1fr !important; }
      ${ROWS}:last-child ${WHO} { order: 2; }
      ${STAND} { position: relative !important; padding-left: 0.4rem !important; }
    `,
  },
];

await shootStrips({ title: '名前の位置の案', plans: PLANS });
