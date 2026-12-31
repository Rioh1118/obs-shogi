const BARE = `
  .hand-container { background: none !important; }
  .hand-container::before { display: none; }
`;

const NAME_BESIDE_PIECES = `
  .game-board--stacked .game-board__hand:not(:has(.stand-clock)) .hand-header { grid-row: 1 / -1; }
`;

export const PLANS = [
  { id: 'now', name: '今の画面', css: '' },
  {
    id: 'whole',
    name: '案1 盤の辺と同じ長さ、名前と時計も駒台の上',
    css: `${BARE}${NAME_BESIDE_PIECES}
      .game-board__hand { position: relative; border-radius: 3px; }
      .game-board__hand::before { content: ""; position: absolute; inset: 0; border-radius: inherit; background: rgba(21, 24, 25, 0.42); }
      .game-board__hand > * { position: relative; }
      .game-board--beside .game-board__hand {
        padding: 0.4rem 0 1.2rem;
        background: url(/src/assets/hand.png) center / cover;
      }
      .game-board--beside .game-board__hand--bottomRight { padding: 1.2rem 0 0.4rem; }
      .game-board--beside .hand-container { width: 100%; }
      .game-board--beside .hand-header { max-width: 100%; padding: 0 0.4rem; }
      .game-board--beside .game-board__aside { margin: 0; }
      .game-board--stacked .game-board__hand {
        padding-left: 1.2rem;
        background: url(/src/assets/hand.png) center / 100% 19.7rem;
      }
      .game-board__hand .hand-header__turn,
      .game-board__hand .stand-clock :not(.stand-clock__main--running) { color: #e8e4da; }
      .game-board__hand .stand-clock--turn { background: rgba(21, 24, 25, 0.6); }
    `,
  },
  {
    id: 'lines',
    name: '案2 盤の升の線とそろえる',
    css: `${NAME_BESIDE_PIECES}
      .game-board--beside .hand-container { height: calc(var(--bw) * 0.496); }
      .game-board--stacked .game-board__hand {
        padding: 0 3.986%;
        grid-template-columns: minmax(0, 3fr) minmax(0, 6fr);
        column-gap: 0;
      }
    `,
  },
  {
    id: 'outside',
    name: '案3 盤の辺と同じ長さ、名前と時計は駒台の外',
    css: `
      .game-board--beside .hand-container {
        flex: 1 1 0;
        height: auto;
        min-height: calc(var(--cell) * 4 + 2 * var(--hand-pad));
        grid-template-rows: repeat(4, var(--cell));
      }
      .game-board--beside .player-hand { align-content: end; }
      .game-board--stacked .game-board__cluster {
        --bw: min(100cqw - 3.2rem, (100cqh - 2 * (var(--strip) + 2.8rem) - 1.2rem) / 1.10478);
      }
      .game-board--stacked .game-board__hand {
        height: calc(var(--strip) + 2.8rem);
        grid-template: "name aside" 2.8rem "hand hand" var(--strip) / minmax(0, 1fr) auto;
        gap: 0 1.2rem;
      }
      .game-board--stacked .game-board__hand--bottomRight {
        grid-template: "hand hand" var(--strip) "name aside" 2.8rem / minmax(0, 1fr) auto;
      }
      .game-board--stacked .game-board__hand .hand-header { max-height: 2.8rem; }
      .game-board--stacked .hand-header__name { -webkit-line-clamp: 1; line-clamp: 1; }
    `,
  },
];

export const SCENES = [
  { id: 'main-idle', name: '標準、持ち駒1枚' },
  { id: 'main-hands', name: '標準、持ち駒が多い' },
  { id: 'play-clock-main', name: '標準、対局中' },
  { id: 'main-long', name: '標準、長い名前' },
  { id: 'wide-idle', name: '盤を広くする、持ち駒1枚' },
  { id: 'wide-hands', name: '盤を広くする、持ち駒が多い' },
  { id: 'wide-clock', name: '盤を広くする、対局中' },
  { id: 'wide-long', name: '盤を広くする、長い名前' },
];

export const SIZES = ['1600x1000', '1280x720', '1024x640'];
