// `owner.mjs` と `wood.mjs` が使用する。局面の編集の駒台を、標準の配置と同じく、盤の左右に配置する。

const CODES = ['HI', 'KA', 'KI', 'GI', 'KY', 'KE', 'FU'];

export const EDITOR = `
  .pos-editor__table {
    --gap: 1.4rem;
    --board-w: min(100cqh * 0.90515, (100cqw - 2 * var(--gap)) / 1.59);
    --cell: calc(var(--board-w) * 0.102);
    --hand-w: calc(var(--board-w) * 0.295);
    --pad: calc(var(--board-w) * 0.018);
    width: max-content; height: 100%; align-content: center;
    grid-template-columns: var(--hand-w) var(--board-w) var(--hand-w); column-gap: var(--gap);
  }
  .pos-editor__stand-row { display: flex; flex-direction: column; gap: 0.8rem; justify-content: flex-start; align-items: stretch; }
  .pos-editor__stand-row:last-child { justify-content: flex-end; }
  .pos-editor__who { order: 1; padding: 0; text-align: left; color: #e8e4da; }
  .pos-editor__stand-row:last-child .pos-editor__who { order: -1; }
  .pos-editor__who:has(.pos-editor__turn) { font-weight: 600; }
  .pos-editor__turn { font-weight: 400; color: #a9acad; margin-left: 0.8rem; }
  .pos-editor__stand {
    position: relative; height: calc(var(--cell) * 4 + 2 * var(--pad)); padding: var(--pad); border-radius: 3px;
    display: grid; grid-template: repeat(4, minmax(0, 1fr)) / 1fr 1fr;
    background: linear-gradient(rgba(21,24,25,.42), rgba(21,24,25,.42)), url("/src/assets/hand.png") center / cover;
  }
  .pos-editor__stand::before { content: none; }
  .pos-editor__stack { display: flex; justify-content: flex-start; align-items: center; height: auto; }
  .pos-editor__stack .piece { width: calc(var(--cell) * 0.86); height: var(--cell); }
  .pos-editor__stand[data-few] { grid-template: repeat(4, minmax(0, 1fr)) / repeat(3, auto); justify-content: center; }
  .pos-editor__stand--drop::after { outline: 1px solid #a9acad !important; outline-offset: -1px !important; }
  .pos-editor__count { position: static; background: none; padding: 0; min-width: 1.2em; }
  ${CODES.map((k, i) => {
    const [r, c] = [Math.floor(i / 2) + 1, (i % 2) + 1];
    return `.pos-editor__stack[data-kind="${k}"] { grid-area: ${r} / ${c}; } .pos-editor__stand-row:first-child .pos-editor__stack[data-kind="${k}"] { grid-area: ${5 - r} / ${c}; }`;
  }).join('\n')}
`;

// 標準の配置の駒台と同じく、3枚以下の持ち駒は、最も強い駒の種類の行に並べる
export const arrange = () => {
  const rows = { HI: 1, KA: 1, KI: 2, GI: 2, KY: 3, KE: 3, FU: 4 };
  for (const stand of document.querySelectorAll('.pos-editor__stand')) {
    const stacks = [...stand.querySelectorAll('.pos-editor__stack')];
    const order = Object.keys(rows);
    if (stacks.length === 0 || stacks.length > 3 || stand.querySelector('.pos-editor__count')) continue;
    stand.dataset.few = '';
    stacks.sort((a, b) => order.indexOf(a.dataset.kind) - order.indexOf(b.dataset.kind));
    const row = rows[stacks[0].dataset.kind];
    stacks.forEach((el, i) => el.style.setProperty('grid-area', `${stand.dataset.color === '0' ? row : 5 - row} / ${i + 1}`, 'important'));
  }
};
