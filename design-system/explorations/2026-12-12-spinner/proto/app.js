// 案の画面。製品の撮影を下敷きにし、待ちの表示だけを描く。#p=<案>&screen=<画面>&state=<状態>
//   p=cur は今の製品をそのまま撮った画像（待っているコマンドの応答を止めて撮った）
(() => {
  const { BASES, BOXES } = window.__PROTO__;
  const SCREENS = window.__SCREENS__;
  const M = window.__mark;
  const root = document.getElementById('proto');

  const at = (b, extra = '') => `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;${extra}`;

  function overlay(p, screen, st, box) {
    const form = SCREENS[screen].form;
    if (form === 'row') return `<div class="ov" style="${at(box.row)}">${M.row(p, st)}</div>`;
    if (form === 'area') return `<div class="ov ov--area" style="${at(box.area)}">${M.area(p, st)}</div>`;
    // ボタン: 右端を今のボタンの右端に揃え、「キャンセル」と並べて描く
    const right = window.innerWidth - (box.button.x + box.button.w);
    return `<div class="ov ov--foot" style="right:${right}px;top:${box.button.y}px;height:${box.button.h}px">
      <button type="button" class="w-btn w-btn--md" data-part="キャンセル">キャンセル</button>${M.button(p, st)}</div>`;
  }

  function draw({ p = 'a', screen = 'search', state = 'short' }) {
    const size = `${window.innerWidth}x${window.innerHeight}`;
    const key = `${screen}@${size}`;
    const box = BOXES[key];
    root.classList.toggle('is-reduced', state === 'reduce');
    if (!box) {
      root.innerHTML = `<p class="missing">下敷きが無い: ${key}</p>`;
      return;
    }
    if (p === 'cur') {
      root.innerHTML = `<img class="base" src="${BASES[`cur-${key}`]}" alt="">`;
      return;
    }
    const states = SCREENS[screen];
    const st = states[state] ?? states.short;
    root.innerHTML = `<img class="base" src="${BASES[`base-${key}`]}" alt="">${overlay(p, screen, st, box)}`;
  }

  const read = () => Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  window.__setProto = (o) => {
    location.hash = new URLSearchParams(o).toString();
    draw(o);
  };
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d) return;
    if (d.type === 'obs-set') window.__setProto(d.next);
    if (d.type !== 'obs-part') return;
    const el = document.elementFromPoint(d.x, d.y)?.closest('[data-part]');
    e.source?.postMessage({ type: 'obs-part-reply', id: d.id, part: el?.dataset.part ?? null, text: el?.textContent?.trim().slice(0, 60) ?? '' }, '*');
  });
  window.addEventListener('resize', () => draw(read()));
  draw(read());
})();
