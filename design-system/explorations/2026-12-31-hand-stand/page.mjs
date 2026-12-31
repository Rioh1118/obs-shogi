import { PLANS, SCENES, SIZES } from './plans.mjs';

const options = (items) => items.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');

export const comparePage = () => `<!doctype html>
<html lang="ja"><meta charset="utf-8"><title>駒台の大きさの案</title>
<style>
  body { margin: 0; padding: 16px; background: #0c0e0e; color: #e8e4da; font: 14px/1.6 sans-serif; }
  .controls { display: flex; gap: 12px; margin-bottom: 16px; }
  select { font: inherit; padding: 4px 8px; }
  main { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  figure { margin: 0; } figcaption { margin-bottom: 4px; font-weight: 600; }
  img { width: 100%; display: block; cursor: zoom-in; }
</style>
<div class="controls">
  <select id="scene" aria-label="場面">${options(SCENES.map((s) => [s.id, s.name]))}</select>
  <select id="size" aria-label="ウィンドウの大きさ">${options(SIZES.map((s) => [s, s]))}</select>
</div>
<main>${PLANS.map((p) => `<figure><figcaption>${p.name}</figcaption><a target="_blank"><img data-plan="${p.id}" alt="${p.name}"></a></figure>`).join('')}</main>
<script>
  const show = () => document.querySelectorAll('img').forEach((img) => {
    img.src = scene.value + '-' + img.dataset.plan + '@' + size.value + '.png';
    img.parentElement.href = img.src;
  });
  scene.onchange = size.onchange = show;
  show();
</script></html>
`;
