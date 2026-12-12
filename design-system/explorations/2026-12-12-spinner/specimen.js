// 見本の1枚。案ごとに置き方を並べる
(() => {
  const M = window.__mark;
  const S = window.__SCREENS__;
  const NAMES = { a: 'A 細い輪', b: 'B 区切りの線', c: 'C 語の「…」' };
  const cell = (html, cls = '') => `<td><div class="cell ${cls}">${html}</div></td>`;
  const foot = (p) => `<div class="foot"><button type="button" class="w-btn w-btn--md">キャンセル</button>${M.button(p, S.save.short)}</div>`;
  document.getElementById('rows').innerHTML = ['a', 'b', 'c']
    .map(
      (p) => `<tr><th scope="row">${NAMES[p]}</th>
      ${cell(foot(p), 'cell--foot')}
      ${cell(M.row(p, S.search.short), 'cell--row')}
      ${cell(M.row(p, S.search.long), 'cell--row')}
      ${cell(M.area(p, S.board.short), 'cell--stage')}
      ${cell(M.area(p, S.board.long), 'cell--stage')}
      ${cell(`${M.row(p, S.search.short)}${M.area(p, S.settings.short)}`, 'cell--reduced is-reduced')}</tr>`,
    )
    .join('');
  document.getElementById('reduce').addEventListener('change', (e) => document.body.classList.toggle('is-reduced', e.target.checked));
})();
