/**
 * 表示中のページの違反を、種類（`kind`）ごとに返す。
 *
 * Playwright の `page.evaluate` が、関数を文字列に変換してページの中で実行する。関数の外の変数は参照できない。
 *
 * - `outside`: 文字が、枠線または背景色がある要素の外にある
 * - `cut`: 文字の一部が表示されないで、省略記号も表示されない
 * - `squeezed`: 値、タグ、ボタンの短い文字が、幅の不足で改行されている
 * - `noReveal`: 省略した文字の全文を、`title` で表示できない
 * - `overlap`: 文字が、別の文字、または隣の背景色がある要素と重なっている
 * - `touch`: 別々のセルの文字の間に、間隔がない
 * - `lost`: 選択している行が、一覧の表示範囲の外にある
 * - `offscreen`: 操作できる要素が画面の外にあり、スクロールしても表示されない
 * - `covered`: 操作できる要素または文字が、通知などの別の要素の下にある
 * - `clipped`: 開いた一覧、メニュー、ダイアログの端が、祖先の要素で切り取られているか、別の要素の下または画面の外にある
 * - `nested`: 枠線と角丸がある要素が、3つ以上の階層で入れ子になっている
 * - `gradient`: 背景がグラデーションである
 * - `sideBar`: 角丸の要素の1辺だけに、太い線がある
 * - `unevenGap`: アイコンだけのボタンの列で、間隔が一致しない
 * - `smallPiece`: 盤の駒の要素が、升より小さい
 * - `contrast`: 文字と背景のコントラスト比が、4.5:1（大きな文字は 3:1）より小さい
 * - `tiny`: 文字の大きさが 11px より小さい
 * - `dragDead`: タイトルバーに、ドラッグでウィンドウを移動できない部分がある
 * - `titleOnly`: 操作できる要素の名前が `title` だけにある
 */
export function measureScreen(opts = {}) {
  const TOL = 1.5;
  const SHORT = opts.shortText ?? 18;
  const findings = [];

  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const style = (el) => window.getComputedStyle(el);

  const alpha = (color) => {
    if (!color || color === 'transparent') return 0;
    const m = color.match(/rgba?\(([^)]+)\)/);
    if (m) {
      const parts = m[1].split(/[,/]\s*|\s+/).filter(Boolean);
      return parts.length >= 4 ? Number.parseFloat(parts[3]) : 1;
    }
    const s = color.match(/\/\s*([\d.]+)\s*\)/);
    return s ? Number.parseFloat(s[1]) : 1;
  };

  const pathOf = (el) => {
    const parts = [];
    let cur = el;
    while (cur && cur !== document.body && parts.length < 4) {
      const cls = typeof cur.className === 'string' ? cur.className.trim().split(/\s+/)[0] : '';
      parts.unshift(cls ? `.${cls}` : cur.tagName.toLowerCase());
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  };

  const isVisible = (el) => {
    if (el.closest('details:not([open])') && !el.closest('summary')) return false;
    let cur = el;
    while (cur && cur !== document.documentElement) {
      const s = style(cur);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < 0.05) return false;
      cur = cur.parentElement;
    }
    return true;
  };

  const paintsBox = (el) => {
    const s = style(el);
    const bordered = ['Top', 'Right', 'Bottom', 'Left'].filter(
      (side) =>
        Number.parseFloat(s[`border${side}Width`]) > 0 &&
        s[`border${side}Style`] !== 'none' &&
        alpha(s[`border${side}Color`]) > 0.03,
    );
    const filled = alpha(s.backgroundColor) > 0.03 || s.backgroundImage !== 'none';
    return { bordered: bordered.length, filled };
  };

  const isClipped = (s) => /(hidden|clip|auto|scroll)/.test(`${s.overflowX}`);
  const scrollsY = (s) => /(auto|scroll)/.test(s.overflowY);
  const scrollsX = (s) => /(auto|scroll)/.test(s.overflowX);

  const FLOATING = '.notice-layer, .updater-band';
  const scope = [...document.querySelectorAll('[aria-modal="true"]')].at(-1) ?? null;
  const inScope = (el) => !scope || scope.contains(el) || !!el.closest(FLOATING);

  const boardArea = (el) =>
    !!el.closest('.board-container, .hand-container, .board-preview__container, .editor-board, canvas');

  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.nodeValue.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const el = node.parentElement;
    if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'OPTION'].includes(el.tagName)) continue;
    if (!inScope(el) || !isVisible(el) || boardArea(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
    if (rects.length === 0) continue;
    const box = {
      left: Math.min(...rects.map((r) => r.left)),
      top: Math.min(...rects.map((r) => r.top)),
      right: Math.max(...rects.map((r) => r.right)),
      bottom: Math.max(...rects.map((r) => r.bottom)),
    };
    texts.push({ node, el, text, rects, box });
  }

  const push = (kind, el, text, extra = {}) =>
    findings.push({ kind, path: pathOf(el), text: text.slice(0, 60), ...extra });

  const clipRect = (el, rect) => {
    const r = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    let cur = el;
    while (cur && cur !== document.body) {
      const s = style(cur);
      if (isClipped(s) || /(hidden|clip|auto|scroll)/.test(s.overflowY)) {
        const b = cur.getBoundingClientRect();
        r.left = Math.max(r.left, b.left);
        r.top = Math.max(r.top, b.top);
        r.right = Math.min(r.right, b.right);
        r.bottom = Math.min(r.bottom, b.bottom);
      }
      if (s.position === 'fixed') break;
      cur = cur.parentElement;
    }
    r.left = Math.max(r.left, 0);
    r.top = Math.max(r.top, 0);
    r.right = Math.min(r.right, vw);
    r.bottom = Math.min(r.bottom, vh);
    return r;
  };
  const visibleRect = (t) => clipRect(t.el, t.box);
  for (const t of texts) t.visible = visibleRect(t);
  const shown = texts.filter(
    (t) => t.visible.right - t.visible.left > 2 && t.visible.bottom - t.visible.top > 2,
  );

  for (const t of shown) {
    const { el, text, box, rects } = t;

    let cur = el;
    let handled = false;
    let reachableX = false;
    let reachableY = false;
    while (cur && cur !== document.body && !handled) {
      const s = style(cur);
      const clipX = isClipped(s);
      if (scrollsX(s) && cur.scrollWidth > cur.clientWidth + 1) reachableX = true;
      if (scrollsY(s)) reachableY = true;
      if (clipX && !scrollsX(s) && !reachableX) {
        const overX = cur.scrollWidth - cur.clientWidth;
        const b = cur.getBoundingClientRect();
        const cutX = box.right - b.right > TOL || b.left - box.left > TOL;
        if (overX > TOL && cutX) {
          const ellipsis = s.textOverflow === 'ellipsis';
          const clamped = s.webkitLineClamp && s.webkitLineClamp !== 'none';
          if (ellipsis || clamped) {
            const reveal = cur.closest('[title]')?.getAttribute('title') || el.closest('[title]')?.getAttribute('title');
            const isExempt = !!cur.closest('.candidate-table__pv, .move-sequence__pv, .node-name__stem, [data-reveal]');
            const hasReveal = !!reveal || isExempt;
            if (!hasReveal) push('noReveal', cur, text, { over: Math.round(overX) });
          } else {
            push('cut', cur, text, { over: Math.round(box.right - b.right) });
          }
          handled = true;
        }
      }
      if (/(hidden|clip)/.test(s.overflowY) && !scrollsY(s) && !reachableY) {
        const b = cur.getBoundingClientRect();
        const cutY = box.bottom - b.bottom > 3 || b.top - box.top > 3;
        const clamped = s.webkitLineClamp && s.webkitLineClamp !== 'none';
        // 行数の上限で省略した文字は、外側の要素でも欠けとして数えない
        if (cutY && clamped) handled = true;
        else if (cutY && box.bottom - box.top < 60) {
          push('cut', cur, text, { overY: Math.round(Math.max(box.bottom - b.bottom, b.top - box.top)) });
          handled = true;
        }
      }
      cur = cur.parentElement;
    }

    let host = el;
    while (host && host !== document.body) {
      const p = paintsBox(host);
      const s = style(host);
      const inline = s.display === 'inline';
      if (!inline && (p.bordered >= 2 || (p.filled && Number.parseFloat(s.borderTopLeftRadius) > 0))) break;
      if (scrollsX(s) || scrollsY(s)) {
        host = null;
        break;
      }
      host = host.parentElement;
    }
    if (host && host !== document.body && !handled) {
      const b = host.getBoundingClientRect();
      const s = style(host);
      const clippedHere = isClipped(s) || /(hidden|clip)/.test(s.overflowY);
      const dx = Math.max(t.visible.right - b.right, b.left - t.visible.left);
      const dy = Math.max(t.visible.bottom - b.bottom, b.top - t.visible.top);
      if (!clippedHere && (dx > TOL || dy > TOL)) {
        push('outside', host, text, { dx: Math.round(dx), dy: Math.round(dy) });
      }
    }

    const lines = [];
    for (const r of rects) {
      if (!lines.some((y) => Math.abs(y - r.top) < 3)) lines.push(r.top);
    }
    if (lines.length >= 2 && text.length <= SHORT && !/[。、]/.test(text) && !el.querySelector('wbr') && !el.closest('[data-wrap], .fsError__actions')) {
      const s = style(el);
      const prose = ['P', 'LI', 'DD', 'PRE'].includes(el.tagName) && text.length > 12;
      if (!prose && s.whiteSpace !== 'pre' && s.whiteSpace !== 'pre-wrap') {
        push('squeezed', el, text, { lines: lines.length, width: Math.round(el.getBoundingClientRect().width) });
      }
    }
  }

  const blockOf = (el) => {
    let cur = el;
    while (cur.parentElement && style(cur).display === 'inline') cur = cur.parentElement;
    return cur;
  };
  const blocks = new Map();
  for (const t of shown) {
    const b = blockOf(t.el);
    if (!blocks.has(b)) blocks.set(b, []);
    blocks.get(b).push(t);
  }
  for (const [block, list] of blocks) {
    if (list.length < 2 || block.querySelector('br, wbr') || block.closest('[data-wrap], .fsError__actions')) continue;
    const text = list.map((t) => t.text).join(' ');
    if (text.length > SHORT || /[。、]/.test(text) || /^pre/.test(style(block).whiteSpace)) continue;
    const tops = [];
    for (const r of list.flatMap((t) => t.rects)) if (!tops.some((y) => Math.abs(y - r.bottom) < 5)) tops.push(r.bottom);
    if (tops.length >= 2) push('squeezed', block, text, { lines: tops.length, width: Math.round(block.getBoundingClientRect().width) });
  }

  const LAYERS =
    '[role="dialog"], [role="menu"], .form__select-menu, .folder-field__menu, [role="tooltip"], .modal, .notice-layer, .updater-band, .floating-note, .ovl';
  const layerOf = (el) => el.closest(LAYERS);

  const paintsUpTo = (el, other) => {
    for (let cur = el; cur && !cur.contains(other); cur = cur.parentElement) {
      const s = style(cur);
      if (alpha(s.backgroundColor) > 0.5 || s.backgroundImage !== 'none') return true;
    }
    return false;
  };

  // 折り返した文は、行ごとの範囲で比較する。全体を囲む範囲は、同じ行の前後の文を含むためである。
  const overlapOf = (a, b) => {
    let found = null;
    for (const ra of a.rects) {
      for (const rb of b.rects) {
        const left = Math.max(ra.left, rb.left, a.visible.left, b.visible.left);
        const top = Math.max(ra.top, rb.top, a.visible.top, b.visible.top);
        const w = Math.min(ra.right, rb.right, a.visible.right, b.visible.right) - left;
        const h = Math.min(ra.bottom, rb.bottom, a.visible.bottom, b.visible.bottom) - top;
        if (w > 3 && h > 4 && (!found || w * h > found.w * found.h)) found = { left, top, w, h };
      }
    }
    return found;
  };

  for (let i = 0; i < shown.length; i += 1) {
    for (let j = i + 1; j < shown.length; j += 1) {
      const a = shown[i];
      const b = shown[j];
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (layerOf(a.el) !== layerOf(b.el)) continue;
      const shared = overlapOf(a, b);
      if (!shared) continue;
      const { w, h } = shared;
      const mx = shared.left + w / 2;
      const my = shared.top + h / 2;
      const top = document.elementFromPoint(mx, my);
      if (!top) continue;
      const aOnTop = a.el === top || a.el.contains(top) || top.contains(a.el);
      const bOnTop = b.el === top || b.el.contains(top) || top.contains(b.el);
      if (!aOnTop && !bOnTop) continue;
      if (!(aOnTop && bOnTop) && paintsUpTo(aOnTop ? a.el : b.el, aOnTop ? b.el : a.el)) continue;
      push('overlap', a.el, `${a.text.slice(0, 20)} × ${b.text.slice(0, 20)}`, { w: Math.round(w), h: Math.round(h) });
    }
  }

  const marks = [...document.querySelectorAll('svg')]
    .filter((g) => isVisible(g) && !boardArea(g))
    .map((g) => ({ g, r: clipRect(g.parentElement, g.getBoundingClientRect()) }))
    .filter(({ r }) => r.right - r.left > 4 && r.bottom - r.top > 4);
  for (const t of shown) {
    for (const { g, r } of marks) {
      const host = g.closest('button, a, [role="button"]') ?? g.parentElement;
      if (host.contains(t.el) || t.el.contains(g)) continue;
      if (layerOf(host) !== layerOf(t.el)) continue;
      const w = Math.min(t.visible.right, r.right) - Math.max(t.visible.left, r.left);
      const hgt = Math.min(t.visible.bottom, r.bottom) - Math.max(t.visible.top, r.top);
      if (w <= 3 || hgt <= 4) continue;
      const top = document.elementFromPoint(Math.max(t.visible.left, r.left) + w / 2, Math.max(t.visible.top, r.top) + hgt / 2);
      if (!top) continue;
      const related = top === g || g.contains(top) || host === top || host.contains(top) || t.el === top || t.el.contains(top);
      if (!related) continue;
      push('overlap', t.el, `${t.text.slice(0, 20)} × 記号（${host.getAttribute('aria-label') || host.title || pathOf(host)}）`, { w: Math.round(w), h: Math.round(hgt) });
    }
  }

  const cellOf = (el) => {
    let cur = el;
    while (cur && cur !== document.body) {
      if (cur.tagName === 'BUTTON' || style(cur).display === 'table-cell') return cur;
      if (cur.parentElement && /grid/.test(style(cur.parentElement).display)) return cur;
      cur = cur.parentElement;
    }
    return null;
  };
  const cells = shown.map((t) => cellOf(t.el));
  for (let i = 0; i < shown.length; i += 1) {
    for (let j = i + 1; j < shown.length; j += 1) {
      const [ca, cb] = [cells[i], cells[j]];
      if (!ca || !cb || ca === cb || ca.contains(cb) || cb.contains(ca)) continue;
      const first = shown[i].visible.left <= shown[j].visible.left ? 0 : 1;
      const [a, b] = first === 0 ? [shown[i], shown[j]] : [shown[j], shown[i]];
      const [left, right] = first === 0 ? [ca, cb] : [cb, ca];
      const gap = b.visible.left - a.visible.right;
      const h = Math.min(a.visible.bottom, b.visible.bottom) - Math.max(a.visible.top, b.visible.top);
      const short = Math.min(a.visible.bottom - a.visible.top, b.visible.bottom - b.visible.top);
      if (gap < -4 || gap >= 4 || h < short * 0.6) continue;
      const ruled = Number.parseFloat(style(left).borderRightWidth) > 0 || Number.parseFloat(style(right).borderLeftWidth) > 0;
      if (ruled || layerOf(a.el) !== layerOf(b.el)) continue;
      push('touch', a.el, `${a.text.slice(0, 20)} | ${b.text.slice(0, 20)}`, { gap: Math.round(gap) });
    }
  }

  const activeRows = [...document.querySelectorAll('[aria-activedescendant]')].map((list) =>
    document.getElementById(list.getAttribute('aria-activedescendant')),
  );
  const chosenRows = new Set([...document.querySelectorAll('.kifu-row--active, .krow.on, .fcell.on'), ...activeRows.filter(Boolean)]);
  for (const row of chosenRows) {
    if (!inScope(row) || !isVisible(row)) continue;
    const r = row.getBoundingClientRect();
    const v = clipRect(row.parentElement, r);
    if (v.bottom - v.top < r.height * 0.8) push('lost', row, row.textContent.trim().slice(0, 20));
  }

  const focusables = document.querySelectorAll(
    'button, a[href], input, select, textarea, [role="button"], [tabindex="0"], .node-box, .kifu-row, .krow',
  );
  const coverOf = (el, x, y) => {
    const top = document.elementFromPoint(x, y);
    if (!top || top === el || el.contains(top) || top.contains(el)) return null;
    let box = top;
    while (box && box !== document.body && !/fixed|absolute/.test(style(box).position)) box = box.parentElement;
    if (!box || box === document.body || box.contains(el)) return null;
    const invited = box.closest('[role="menu"], [role="dialog"], [role="tooltip"], [class*="pop"], [class*="menu"], [class*="note"]:not([class*="notice"]), .notice-layer__passing');
    return invited && !invited.contains(el) ? null : box;
  };
  // 透明な要素も、前面にあると、下の操作できる要素を押せなくする
  const blockerOf = (el, x, y) => {
    const top = document.elementFromPoint(x, y);
    if (!top || top === el || el.contains(top) || top.contains(el)) return null;
    const { width, height } = el.getBoundingClientRect();
    if (width <= 2 || height <= 2) return null;
    if (el.disabled || style(el).pointerEvents === 'none' || el.closest('[inert], [aria-hidden="true"]')) return null;
    const label = top.closest('label');
    if (label && (label.control === el || label.contains(el))) return null;
    const invited = top.closest('[role="menu"], [role="listbox"], [role="dialog"], [role="tooltip"], .modal, .notice-layer__passing, .form__select-menu, .folder-field__menu');
    return invited && !invited.contains(el) ? null : top;
  };
  const paintedUnder = (el, x, y) => {
    const stack = document.elementsFromPoint(x, y);
    const own = stack.findIndex((hit) => hit === el || el.contains(hit));
    if (own === -1) return null;
    for (const under of stack.slice(own)) {
      if (under === el || under.contains(el) || el.contains(under)) {
        if (alpha(style(under).backgroundColor) > 0.5 || style(under).backgroundImage !== 'none') return null;
        continue;
      }
      if (boardArea(under) || under.closest('.board, .hand, .strip')) return null;
      const s = style(under);
      if (alpha(s.backgroundColor) > 0.5) {
        const b = under.getBoundingClientRect();
        const t = el.getBoundingClientRect();
        if (b.top <= t.top + 1 && b.bottom >= t.bottom - 1) return null;
        return under;
      }
    }
    return null;
  };
  const hiddenBy = (el, x, y) => {
    const top = document.elementFromPoint(x, y);
    if (!top || top === el || el.contains(top) || top.contains(el)) return null;
    let painted = null;
    let stuck = null;
    for (let cur = top; cur && cur !== document.body && !cur.contains(el); cur = cur.parentElement) {
      const s = style(cur);
      if (!painted && (alpha(s.backgroundColor) > 0.5 || s.backgroundImage !== 'none')) painted = cur;
      if (s.position === 'sticky') stuck = cur;
    }
    if (!painted) return null;
    const invited = painted.closest('[role="menu"], .form__select-menu, .folder-field__menu, [role="dialog"], [role="tooltip"], .notice-toast');
    if (invited && !invited.contains(el)) return null;
    if (stuck) {
      let host = stuck.parentElement;
      while (host && host !== document.body && !scrollsY(style(host)) && !scrollsX(style(host))) host = host.parentElement;
      if (host && host.contains(el)) return null;
    }
    return painted;
  };
  for (const t of shown) {
    const v = t.visible;
    const x = (v.left + v.right) / 2;
    // elementFromPoint は座標を丸めるので、端から1px以内の点では、隣の要素を返す場合がある。
    const at = (f) => Math.max(v.top + 1, Math.min(v.bottom - 1, v.top + (v.bottom - v.top) * f));
    const over = coverOf(t.el, x, at(0.5)) ?? [0.2, 0.5, 0.8].map((f) => hiddenBy(t.el, x, at(f))).find(Boolean);
    if (over) push('covered', t.el, `${t.text.slice(0, 20)} ← ${pathOf(over)}`);
    const under = [0.1, 0.5, 0.9].map((f) => paintedUnder(t.el, v.left + (v.right - v.left) * f, at(0.5))).find(Boolean);
    if (under) push('overlap', t.el, `${t.text.slice(0, 20)} × ${pathOf(under)}`);
  }
  for (const el of focusables) {
    if (!inScope(el) || !isVisible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (cx > 0 && cy > 0 && cx < vw && cy < vh) {
      const over = coverOf(el, cx, cy) ?? blockerOf(el, cx, cy);
      if (over) {
        let clippedAway = false;
        let cur = el.parentElement;
        while (cur && cur !== document.body) {
          const cs = style(cur);
          if (/(hidden|clip|auto|scroll)/.test(cs.overflowY)) {
            const b = cur.getBoundingClientRect();
            if (cy < b.top + 1 || cy > b.bottom - 1) clippedAway = true;
          }
          cur = cur.parentElement;
        }
        if (!clippedAway) push('covered', el, `${el.getAttribute('aria-label') || el.title || el.textContent.trim().slice(0, 20)} ← ${pathOf(over)}`);
      }
    }
    const out = r.right > vw + TOL || r.bottom > vh + TOL || r.left < -TOL || r.top < -TOL;
    if (!out) continue;
    let reachable = false;
    let cur = el.parentElement;
    while (cur && cur !== document.body) {
      const s = style(cur);
      if (scrollsY(s) || scrollsX(s)) {
        reachable = true;
        break;
      }
      cur = cur.parentElement;
    }
    if (!reachable) push('offscreen', el, el.getAttribute('aria-label') || el.title || el.textContent.trim() || el.tagName);
  }

  for (const list of document.querySelectorAll('[role="listbox"], [role="menu"], [role="dialog"]:not([aria-modal="true"])')) {
    if (!inScope(list) || !isVisible(list)) continue;
    if (!/^(fixed|absolute)$/.test(style(list).position)) continue;
    const r = list.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const INSET = 6;
    const xs = [r.left + INSET, (r.left + r.right) / 2, r.right - INSET];
    const ys = [r.top + INSET, (r.top + r.bottom) / 2, r.bottom - INSET];
    const hidden = xs.flatMap((x) => ys.map((y) => [x, y])).find(([x, y]) => {
      if (x < 0 || y < 0 || x > vw || y > vh) return true;
      const hit = document.elementFromPoint(x, y);
      return !hit || !list.contains(hit);
    });
    const beyond = Math.max(0, -r.left, -r.top, r.right - vw, r.bottom - vh);
    if (hidden || beyond > TOL) {
      const hit = hidden ? document.elementFromPoint(hidden[0], hidden[1]) : null;
      push('clipped', list, `${(list.textContent || '').trim().slice(0, 20)} ← ${hit ? pathOf(hit) : '画面の外'}`, { beyond: Math.round(beyond) });
    }
  }

  for (const el of document.querySelectorAll('button, [role="button"]')) {
    if (!inScope(el) || !isVisible(el) || !el.title) continue;
    if (el.innerText.trim() || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')) continue;
    push('titleOnly', el, el.title);
  }

  const seenNested = new Set();
  for (const el of document.querySelectorAll('body *')) {
    if (!inScope(el) || el.closest('svg') || boardArea(el) || !isVisible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 16) continue;
    const s = style(el);

    if (/gradient\(/.test(s.backgroundImage) && r.width * r.height > 900) {
      push('gradient', el, (el.textContent || '').trim().slice(0, 24), { w: Math.round(r.width), h: Math.round(r.height) });
    }

    const radius = Number.parseFloat(s.borderTopLeftRadius) || 0;
    const p = paintsBox(el);

    if (radius >= 3) {
      const sides = ['Left', 'Right', 'Top', 'Bottom'].map((side) => Number.parseFloat(s[`border${side}Width`]) || 0);
      const oneSide = sides[0] >= 2 && sides[0] > sides[1] + 1 && (p.filled || p.bordered > 1);
      const insetBar = /inset\s+-?[2-9]px 0px 0px/.test(s.boxShadow) || /rgb[^)]*\)\s+-?[2-9]px 0px 0px 0px inset/.test(s.boxShadow);
      const before = window.getComputedStyle(el, '::before');
      const after = window.getComputedStyle(el, '::after');
      const bar = [before, after].some(
        (b) =>
          b.content !== 'none' &&
          b.position === 'absolute' &&
          Number.parseFloat(b.width) >= 1 &&
          Number.parseFloat(b.width) <= 5 &&
          Number.parseFloat(b.height) > r.height * 0.3 &&
          alpha(b.backgroundColor) > 0.2,
      );
      if ((oneSide || insetBar || bar) && (p.filled || p.bordered > 0)) {
        push('sideBar', el, (el.textContent || '').trim().slice(0, 24));
      }
    }

    const isCard = radius >= 3 && p.bordered >= 3 && r.width > 60 && r.height > 40;
    if (isCard) {
      let depth = 1;
      let cur = el.parentElement;
      while (cur && cur !== document.body) {
        const cs = style(cur);
        const cr = cur.getBoundingClientRect();
        if ((Number.parseFloat(cs.borderTopLeftRadius) || 0) >= 3 && paintsBox(cur).bordered >= 3 && cr.width > 60) depth += 1;
        cur = cur.parentElement;
      }
      if (depth >= 3) {
        const key = pathOf(el);
        if (!seenNested.has(key)) {
          seenNested.add(key);
          push('nested', el, (el.textContent || '').trim().slice(0, 24), { depth });
        }
      }
    }
  }

  const iconRows = new Map();
  for (const b of document.querySelectorAll('button, [role="button"]')) {
    if (!inScope(b) || !isVisible(b) || boardArea(b) || !b.querySelector('svg') || (b.textContent || '').trim()) continue;
    const r = b.getBoundingClientRect();
    const key = `${Math.round(r.top)}|${Math.round(r.width)}|${Math.round(r.height)}`;
    if (!iconRows.has(key)) iconRows.set(key, []);
    iconRows.get(key).push({ b, r });
  }
  const drawnBetween = (a, c) => {
    if (c.r.left - a.r.right < 2) return false;
    const hit = document.elementFromPoint((a.r.right + c.r.left) / 2, (a.r.top + a.r.bottom) / 2);
    return !!hit && !hit.contains(a.b) && !hit.contains(c.b);
  };
  for (const row of iconRows.values()) {
    row.sort((p, q) => p.r.left - q.r.left);
    const chains = [[row[0]]];
    for (const cur of row.slice(1)) {
      const prev = chains.at(-1).at(-1);
      const gap = cur.r.left - prev.r.right;
      if (gap > 24 || gap < -TOL || drawnBetween(prev, cur)) chains.push([cur]);
      else chains.at(-1).push(cur);
    }
    for (const chain of chains) {
      if (chain.length < 3) continue;
      const gaps = chain.slice(1).map((c, i) => Math.round(c.r.left - chain[i].r.right));
      if (Math.max(...gaps) - Math.min(...gaps) <= TOL) continue;
      const names = chain.map((c) => c.b.getAttribute('aria-label') || c.b.getAttribute('title') || '?').join(' ');
      push('unevenGap', chain[0].b.parentElement, names, { gaps });
    }
  }

  for (const grid of document.querySelectorAll('body *')) {
    if (grid.children.length !== 81 || !inScope(grid) || !isVisible(grid)) continue;
    for (const cell of grid.children) {
      const piece = [...cell.querySelectorAll('[data-piece]')].find((p) => !p.closest('.promotion-choice'));
      if (!piece) continue;
      const pr = piece.getBoundingClientRect();
      if (pr.height >= cell.clientHeight * 0.97 && pr.width >= cell.clientWidth * 0.97) continue;
      push('smallPiece', grid, piece.getAttribute('data-piece') || '', { ratio: Number((pr.height / cell.clientHeight).toFixed(2)) });
      break;
    }
  }

  const parseColor = (color) => {
    const m = color.match(/^rgba?\(([^)]+)\)$/);
    if (m) {
      const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return [r, g, b, a];
    }
    const c = color.match(/^color\(srgb ([^)]+)\)$/);
    if (c) {
      const [r, g, b, a = 1] = c[1].split(/[\s/]+/).filter(Boolean).map(Number);
      return [r * 255, g * 255, b * 255, a];
    }
    return null;
  };
  const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]));
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map((v) => {
      const x = v / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const groundOf = (el) => {
    const layers = [];
    let cur = el;
    while (cur) {
      const s = style(cur);
      if (s.backgroundImage !== 'none') return null;
      const c = parseColor(s.backgroundColor);
      if (!c) return null;
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
      cur = cur.parentElement;
    }
    let rgb = [18, 20, 22];
    for (const layer of layers.reverse()) rgb = over(layer, rgb);
    return rgb;
  };
  const opacityOf = (el) => {
    let o = 1;
    for (let cur = el; cur; cur = cur.parentElement) o *= Number(style(cur).opacity);
    return o;
  };
  for (const t of shown) {
    const { el, text } = t;
    const s = style(el);
    const size = Number.parseFloat(s.fontSize);
    if (size < 11 - 0.05) push('tiny', el, text, { size });
    if (el.closest(':disabled, [aria-disabled="true"]')) continue;
    const fg = parseColor(s.color);
    const ground = groundOf(el);
    if (!fg || !ground) continue;
    const shownColor = over([...fg.slice(0, 3), fg[3] * opacityOf(el)], ground);
    const [hi, lo] = [luminance(shownColor), luminance(ground)].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5) - 0.02) push('contrast', el, text, { ratio: Number(ratio.toFixed(2)) });
  }

  // Tauri は、押した要素から祖先の順に `data-tauri-drag-region` を検索して、`false` の要素がある場合は、
  // ウィンドウの移動を開始しない。
  for (const el of document.querySelectorAll('[data-tauri-drag-region="false"]')) {
    if (!el.parentElement?.closest('[data-tauri-drag-region]:not([data-tauri-drag-region="false"])')) continue;
    if (!isVisible(el)) continue;
    const pressables = [...el.querySelectorAll('button, a[href], input, select, textarea, [role="button"]')];
    const own = el.getBoundingClientRect();
    const rects = (pressables.length ? pressables : [el]).map((b) => b.getBoundingClientRect());
    const inner = {
      left: Math.min(...rects.map((r) => r.left)),
      top: Math.min(...rects.map((r) => r.top)),
      right: Math.max(...rects.map((r) => r.right)),
      bottom: Math.max(...rects.map((r) => r.bottom)),
    };
    const spare = Math.max(inner.left - own.left, inner.top - own.top, own.right - inner.right, own.bottom - inner.bottom);
    if (spare > TOL) push('dragDead', el, el.getAttribute('aria-label') ?? '', { spare: Math.round(spare) });
  }

  const merged = new Map();
  for (const f of findings) {
    const key = `${f.kind}|${f.path}|${f.kind === 'nested' || f.kind === 'gradient' || f.kind === 'sideBar' ? '' : f.text}`;
    const prev = merged.get(key);
    if (prev) prev.count += 1;
    else merged.set(key, { ...f, count: 1 });
  }
  return [...merged.values()];
}
