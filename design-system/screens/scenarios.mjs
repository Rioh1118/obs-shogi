import { FIXTURES, ROOT } from './fixtures.mjs';

const APP = '/app/panel/filetree';
const modal = (name, params = {}) => `${APP}?${new URLSearchParams({ modal: name, ...params })}`;

const settle = (page, ms = 350) => page.waitForTimeout(ms);

async function press(page, locator) {
  const el = typeof locator === 'string' ? page.locator(locator).first() : locator;
  try {
    await el.click({ timeout: 1500 });
  } catch {
    await el.dispatchEvent('click');
  }
}

async function clickNode(page, name) {
  await press(page, page.locator('.node-box').filter({ hasText: name }).first());
}

async function openKifu(page, names) {
  for (const name of names) {
    await clickNode(page, name);
    await page.waitForTimeout(120);
  }
  await page.waitForSelector('.kifu__list', { timeout: 5000 }).catch(() => {});
  await settle(page, 250);
}

async function openEngineFolder(page) {
  await settle(page, 300);
  const toggle = page.locator('.engineFolder__toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await press(page, toggle);
  await settle(page, 150);
}

async function openKifuHeader(page) {
  await press(page, '.app-header button:has-text("棋譜の情報")');
  await settle(page, 400);
}

async function openKifuSearch(page) {
  await press(page, page.getByRole('button', { name: '棋譜を検索' }));
  await settle(page, 400);
}

async function openPositionSearch(page) {
  await press(page, '[title^="局面検索"]');
  await settle(page, 900);
}

const searchKifu = (query, ...keys) => async (page) => {
  await page.getByRole('combobox').fill(query);
  await settle(page, 400);
  for (const key of keys) await page.keyboard.press(key);
  await settle(page, 200);
};

const MAIN_KIFU = ['角換わり.kif'];
const STUDY_SFEN = FIXTURES.normal.study.positions[0].sfen;
const LONG_KIFU = ['第12回全国アマチュア将棋選手権大会 決勝トーナメント準決勝 角換わり腰掛け銀同型.kif'];

async function goTo(page, n) {
  const row = page.locator(`#kifu-row-${n}, [id$="-${n}"].kifu-row`).first();
  if (await row.count()) {
    await row.scrollIntoViewIfNeeded();
    await row.locator('.kifu-row__move').click();
  } else {
    for (let i = 0; i < n; i += 1) await page.locator('[title^="次の手"]').click();
  }
  await settle(page, 250);
}

async function enterTrial(page) {
  await press(page, '[title^="検討盤に入る"]');
  await settle(page, 300);
}

async function enterTrialAndPass(page) {
  await enterTrial(page);
  await press(page, '[aria-label="手番を渡す"]');
  await settle(page, 400);
}

async function startAnalysis(page) {
  await press(page, '[title^="検討を開始"]');
  await settle(page, 900);
}

async function startGame(page) {
  await press(page, '.app-header button:has-text("対局を始める")');
  await settle(page, 400);
  await press(page, page.locator('.side-panel').getByRole('button', { name: '対局を始める', exact: true }));
  await settle(page, 600);
}

async function gameTurn(page) {
  await page.evaluate(() => {
    const now = Date.now();
    window.__obsEmit('game-event', {
      type: 'turnChanged',
      gameId: 'g1',
      side: 'black',
      clocks: {
        black: { mainMs: 0, byoyomiMs: 30000 },
        white: { mainMs: 0, byoyomiMs: 30000 },
        running: { side: 'black', mainZeroAt: now, byoyomiZeroAt: now + 8000 },
      },
    });
  });
  await settle(page, 500);
}

const clockScene = ({ blackName = '自分', black, white, run, flip = false }) => async (page) => {
  await press(page, '.app-header button:has-text("対局を始める")');
  await settle(page, 400);
  await page.getByLabel('☗先手の名前', { exact: true }).fill(blackName);
  await press(page, page.locator('.side-panel').getByRole('button', { name: '対局を始める', exact: true }));
  await settle(page, 900);
  if (!run) return;
  await page.evaluate(({ black, white, run }) => {
    const now = Date.now();
    window.__obsEmit('game-event', {
      type: 'turnChanged',
      gameId: 'g1',
      side: 'black',
      clocks: {
        black,
        white,
        running: {
          side: 'black',
          mainZeroAt: run.main === 0 ? now - 1000 : now + run.main,
          byoyomiZeroAt: now + run.main + run.byoyomi,
        },
      },
    });
  }, { black, white, run });
  await settle(page, 400);
  if (flip) {
    await press(page, '[title^="後手視点にする"]');
    await settle(page, 400);
  }
};

const BYO = 30000;

async function gameOver(page) {
  await page.evaluate(() => {
    const clock = { mainMs: 0, byoyomiMs: 30000 };
    window.__obsEmit('game-event', {
      type: 'over',
      gameId: 'g1',
      result: { winner: 'black', reason: 'resign', detail: null },
      clocks: { black: clock, white: clock, running: null },
    });
  });
  await settle(page, 600);
}

const open = (names, ply) => async (page) => {
  await openKifu(page, names);
  if (ply) await goTo(page, ply);
};

const openComment = async (page) => {
  await page.locator('.kifu-row--active [title="コメントを開く"]').first().click();
  await settle(page, 600);
};

async function dragBy(page, selector, dx, dy) {
  const box = await page.locator(selector).boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}

const showDockTab = (name) => async (page) => {
  await press(page, page.getByRole('tab', { name, exact: true }));
  await settle(page, 300);
};

const then =
  (...fns) =>
  async (page) => {
    for (const fn of fns) await fn(page);
  };

const openSelect = (id) => async (page) => {
  await press(page, `#${id}`);
  await settle(page, 300);
};

const openStudyPicker = async (page) => {
  await press(page, page.getByRole('button', { name: '課題局面から選択' }));
  await settle(page, 500);
};

const fillCreate = async (page) => {
  await page.locator('#pos-editor-file-name').fill('角換わり');
  await page.locator('.pos-editor button[type="submit"]').click();
  await settle(page, 500);
};

const dragEdges = (toward) => async (page) => {
  const { width, height } = page.viewportSize();
  for (const [name, target] of [
    ['サイドバーの幅', (box) => [toward === 'far' ? width - 2 : 2, box.y + box.height / 2]],
    ['ドックの高さ', (box) => [box.x + box.width / 2, toward === 'far' ? 2 : height - 2]],
  ]) {
    const box = await page.getByRole('separator', { name }).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(...target(box), { steps: 8 });
    await page.mouse.up();
  }
  await settle(page);
};

const dragWideDock = (toward) => async (page) => {
  const box = await page.getByRole('separator', { name: 'ドックの高さ' }).boundingBox();
  const x = box.x + box.width / 2;
  await page.mouse.move(x, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, toward === 'far' ? page.viewportSize().height - 2 : 2, { steps: 8 });
  await page.mouse.up();
  await settle(page);
};

const expectRowsInside = (rows, list, least, message) => async (page) => {
  const count = await page.locator(list).evaluate((el, selector) => {
    const view = el.getBoundingClientRect();
    return [...el.querySelectorAll(selector)].filter((row) => {
      const rect = row.getBoundingClientRect();
      return rect.top >= view.top - 0.5 && rect.bottom <= view.bottom + 0.5;
    }).length;
  }, rows);
  if (count < least) throw new Error(`${message}（${count}行）`);
};

const expectNoSpareWhileCut = async (page) => {
  const spare = await page.locator('.analysis-pane__body').evaluate((body) => {
    const lines = [...body.querySelectorAll('.candidate-table__line')];
    if (!lines.some((el) => el.scrollHeight > el.clientHeight + 1)) return 0;
    const rows = [...body.querySelectorAll('.candidate-table__row')];
    const lineHeight = Number.parseFloat(getComputedStyle(lines[0]).lineHeight);
    const room = body.getBoundingClientRect().bottom - rows.at(-1).getBoundingClientRect().bottom;
    return Math.floor(room / (rows.length * lineHeight));
  });
  if (spare > 0) throw new Error(`読み筋を省略しているのに、全部の候補手をあと${spare}行増やせる高さが余っている`);
};

const growDockByKeys = (presses) => async (page) => {
  await page.getByRole('separator', { name: 'ドックの高さ' }).focus();
  for (let i = 0; i < presses; i += 1) await page.keyboard.press('ArrowDown');
  await settle(page);
  if ((await page.locator('.analysis-pane__body--pv-wrapped').count()) === 0) throw new Error('ドックを高くしても、読み筋の行数が増えない');
  await expectRowsInside('.candidate-table__row', '.candidate-table', 5, '読み筋の行数が増えると、候補手が全部見えない')(page);
};

const expectNoFocusRing = async (page) => {
  const outline = await page.getByRole('separator', { name: 'ドックの高さ' }).evaluate((el) => getComputedStyle(el).outlineStyle);
  if (outline !== 'none') throw new Error('ドラッグした境界に、フォーカスのリングを表示している');
};

const SELECT_SCENARIOS = [
  ['game-start-position', '対局を始める', modal('game-start'), 'normal'],
  ['game-start-black', '対局を始める', modal('game-start'), 'normal'],
  ['game-start-white', '対局を始める', modal('game-start'), 'normal'],
  ['game-start-folder', '対局を始める', modal('game-start'), 'normal'],
  ['pos-editor-handicap', '棋譜を作成', modal('create-file', { tab: 'create', dir: ROOT }), 'normal'],
  ['pos-editor-dir', '棋譜を作成', modal('create-file', { tab: 'create', dir: ROOT }), 'normal'],
  ['pos-editor-study-state', '棋譜を作成', modal('create-file', { tab: 'create', dir: ROOT }), 'long', openStudyPicker],
  ['kifu-import-dir', '棋譜を作成', modal('create-file', { tab: 'import', dir: ROOT }), 'normal'],
].map(([id, screen, url, fixture, before]) => ({
  id: `select-${id}`,
  screen,
  state: `選択の一覧を開く（#${id}）`,
  fixture,
  url,
  steps: before ? then(before, openSelect(id)) : openSelect(id),
}));

/**
 * 撮影する場面の一覧。1つの要素が、1つの画面の1つの状態である。
 *
 * `fixture` は `FIXTURES` のキー、`url` は最初に開くパス、`steps` はページを開いた後に実行する操作、
 * `os` は User-Agent を設定する OS である。`os` がない場合は、撮影するコンピューターの OS になる。
 */
const renameKifu = async (page, name) => {
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(name);
  await page.keyboard.press('Enter');
  await settle(page, 500);
};

const renameTwice = async (page) => {
  await page.locator('.node-box').filter({ hasText: '角換わり.kif' }).first().click({ button: 'right' });
  await page.locator('.context-menu__item', { hasText: '名前' }).click();
  await settle(page, 300);
  await renameKifu(page, '相掛かり.kif');
  await renameKifu(page, '相掛かり2.kif');
};

const openRecentBook = async (page) => {
  await press(page, page.locator('.book-empty__item').first());
  await settle(page, 600);
};

const openPositionSave = async (page) => {
  await press(page, '[title^="局面を保存"]');
  await settle(page, 700);
};

const askDelete = (name) => async (page) => {
  await page.locator('.node-box').filter({ hasText: name }).first().click({ button: 'right' });
  await page.locator('.context-menu__item', { hasText: '削除' }).click();
  await settle(page, 300);
};

const expandNotices = async (page) => {
  await page.getByRole('button', { name: /^ほか/ }).click();
  await settle(page, 200);
};

const savePosition = async (page) => {
  await page.locator('[title^="局面を保存"]').click();
  await settle(page, 300);
  await page.locator('.side-panel').getByRole('button', { name: '保存', exact: true }).click();
  await page.locator('.notice-toast').waitFor();
  await settle(page, 200);
};

const rearrangeScene = then(open(MAIN_KIFU, 24), enterTrial, startAnalysis, async (page) => {
  await press(page, '[aria-label="局面を編集"]');
  await settle(page, 200);
  for (const [x, y] of [[6, 7], [7, 5], [2, 8]]) {
    await press(page, `[data-x="${x}"][data-y="${y}"]`);
    await settle(page, 150);
  }
  await page.hover('[data-x="2"][data-y="3"]');
  await settle(page, 300);
});

export const SCENARIOS = [
  { id: 'boot-loading', screen: '起動', state: '待ち', fixture: 'booting', url: '/' },
  { id: 'boot-folder', screen: '最初のフォルダ選択', state: '通常', fixture: 'noRoot', url: '/' },
  { id: 'boot-error', screen: '起動', state: '失敗', fixture: 'configBroken', url: '/' },

  { id: 'welcome', screen: 'ようこそ', state: '通常', fixture: 'normal', url: APP },
  { id: 'welcome-empty', screen: 'ようこそ', state: '空', fixture: 'empty', url: APP },
  { id: 'tree-error', screen: 'ファイルツリー', state: '失敗', fixture: 'treeBroken', url: APP },

  { id: 'main-idle', screen: 'メイン', state: '通常', fixture: 'normal', url: APP, steps: open(MAIN_KIFU, 24) },
  {
    id: 'main-analyzing',
    screen: 'メイン',
    state: '検討中',
    fixture: 'normal',
    url: APP,
    steps: then(open(MAIN_KIFU, 24), startAnalysis),
  },
  { id: 'main-start', screen: 'メイン', state: '開始局面', fixture: 'warned', url: APP, steps: open(MAIN_KIFU) },
  {
    id: 'main-trial',
    screen: 'メイン',
    state: '検討盤（検討中）',
    fixture: 'normal',
    url: APP,
    steps: then(open(MAIN_KIFU, 24), enterTrialAndPass, startAnalysis),
  },
  {
    id: 'main-trial-rearrange',
    screen: 'メイン',
    state: '検討盤（局面を編集する・二歩）',
    fixture: 'normal',
    url: APP,
    steps: rearrangeScene,
  },
  { id: 'main-late', screen: 'メイン', state: '終盤（検討中）', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU, 80), startAnalysis) },
  { id: 'wide-analyzing', screen: 'メイン（盤を広くする）', state: '検討中', fixture: 'normalWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), startAnalysis) },
  { id: 'wide-idle', screen: 'メイン（盤を広くする）', state: '検討していない', fixture: 'normalWideBoard', url: APP, steps: open(MAIN_KIFU, 24) },
  { id: 'wide-hands', screen: 'メイン（盤を広くする）', state: '持ち駒が多い', fixture: 'handsWideBoard', url: APP, steps: then(open(['持ち駒が多い局面.kif'], 5), startAnalysis) },
  {
    id: 'wide-hands-gote',
    screen: 'メイン（盤を広くする）',
    state: '持ち駒が多い・後手視点',
    fixture: 'handsWideBoard',
    url: APP,
    steps: then(open(['持ち駒が多い局面.kif'], 5), async (page) => {
      await page.locator('[title^="後手視点にする"]').click();
      await settle(page);
    }),
  },
  { id: 'wide-trial-rearrange', screen: 'メイン（盤を広くする）', state: '検討盤（局面を編集する・二歩）', fixture: 'normalWideBoard', url: APP, steps: rearrangeScene },
  { id: 'wide-long', screen: 'メイン（盤を広くする）', state: '長い文字', fixture: 'longWideBoard', url: APP, steps: then(open(LONG_KIFU, 24), startAnalysis) },
  { id: 'wide-rows', screen: 'メイン（盤を広くする）', state: '行と評価値バー', fixture: 'rowsWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), startAnalysis) },
  { id: 'wide-dock-tallest', screen: 'メイン（盤を広くする）', state: 'ドックを最大まで高くする', fixture: 'normalWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), startAnalysis, dragWideDock('far'), expectRowsInside('.kifu-row--active', '.kifu__list', 1, 'ドックを最大の高さにすると、現在の手が見えない'), expectRowsInside('.candidate-table__row', '.candidate-table', 5, 'ドックを最大の高さにしても、候補手が全部見えない'), expectNoSpareWhileCut) },
  { id: 'wide-dock-tallest-three', screen: 'メイン（盤を広くする）', state: '候補手が3本・ドックを最大まで高くする', fixture: 'threeCandidatesWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), startAnalysis, dragWideDock('far'), expectRowsInside('.candidate-table__row', '.candidate-table', 3, 'ドックを最大の高さにしても、候補手が全部見えない'), expectNoSpareWhileCut) },
  { id: 'wide-dock-shortest', screen: 'メイン（盤を広くする）', state: 'ドックを最小まで低くする', fixture: 'normalWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), startAnalysis, dragWideDock('near'), expectRowsInside('.candidate-table__row', '.candidate-table', 3, 'ドックを最小の高さにすると、候補手が3行見えない')) },
  { id: 'wide-dock-tallest-notice', screen: 'メイン（盤を広くする）', state: '通知のバー・ドックを最大まで高くする', fixture: 'noticesWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), dragWideDock('far'), expectRowsInside('.kifu-row--active', '.kifu__list', 1, '通知のバーを表示すると、現在の手が見えない')) },
  { id: 'wide-dock-keys', screen: 'メイン（盤を広くする）', state: '矢印キーで、読み筋の行数が増える高さにする', fixture: 'normalWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), startAnalysis, growDockByKeys(5), growDockByKeys(5)) },
  { id: 'wide-dock-focus', screen: 'メイン（盤を広くする）', state: '手を移動してから境界をドラッグする', fixture: 'normalWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), startAnalysis, (page) => page.keyboard.press('ArrowRight'), dragWideDock('far'), expectNoFocusRing) },
  { id: 'wide-dock-shortest-book', screen: 'メイン（盤を広くする）', state: '定跡のタブ・ドックを最小まで低くする', fixture: 'bookTabLongWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), openRecentBook, showDockTab('定跡'), dragWideDock('near'), expectRowsInside('tbody tr', '.book-table', 1, 'ドックを最小の高さにすると、定跡の指し手が1行も見えない')) },
  { id: 'wide-clock', screen: 'メイン（盤を広くする）', state: '対局中', fixture: 'gameOnBoardWideBoard', url: APP, steps: clockScene({ black: { mainMs: 252000, byoyomiMs: BYO }, white: { mainMs: 588000, byoyomiMs: BYO }, run: { main: 252000, byoyomi: BYO } }) },
  { id: 'wide-clock-long', screen: 'メイン（盤を広くする）', state: '対局中・1時間以上と秒読み', fixture: 'gameOnBoardWideBoard', url: APP, steps: clockScene({ black: { mainMs: 5320000, byoyomiMs: BYO }, white: { mainMs: 7200000, byoyomiMs: BYO }, run: { main: 5320000, byoyomi: BYO } }) },
  { id: 'wide-clock-elsewhere', screen: 'メイン（盤を広くする）', state: '対局中・別の棋譜を表示', fixture: 'gameOnBoardWideBoard', url: APP, steps: then(clockScene({ black: { mainMs: 5320000, byoyomiMs: BYO }, white: { mainMs: 588000, byoyomiMs: BYO }, run: { main: 5320000, byoyomi: BYO } }), open(['角換わり.kif'], 5)) },
  { id: 'wide-clock-flipped', screen: 'メイン（盤を広くする）', state: '対局中・後手を手前にした盤', fixture: 'gameOnBoardWideBoard', url: APP, steps: clockScene({ black: { mainMs: 252000, byoyomiMs: BYO }, white: { mainMs: 588000, byoyomiMs: BYO }, run: { main: 252000, byoyomi: BYO }, flip: true }) },
  { id: 'main-hands', screen: 'メイン', state: '持ち駒が多い', fixture: 'hands', url: APP, steps: then(open(['持ち駒が多い局面.kif'], 5), startAnalysis) },
  { id: 'main-long', screen: 'メイン', state: '長い文字', fixture: 'long', url: APP, steps: then(open(LONG_KIFU, 24), startAnalysis) },
  { id: 'main-windows', screen: 'メイン', state: 'Windows', os: 'windows', fixture: 'normal', url: APP, steps: open(MAIN_KIFU, 24) },
  { id: 'main-long-windows', screen: 'メイン', state: '長い文字（Windows）', os: 'windows', fixture: 'long', url: APP, steps: then(open(LONG_KIFU, 24), startAnalysis) },
  { id: 'main-watch-lost', screen: 'メイン', state: '監視が拾えていない', fixture: 'watchLost', url: APP, steps: open(MAIN_KIFU, 24) },
  { id: 'main-error', screen: 'メイン', state: '失敗', fixture: 'error', url: APP, steps: open(MAIN_KIFU, 24) },
  { id: 'main-empty', screen: 'メイン', state: '候補手なし', fixture: 'empty', url: APP },
  { id: 'main-rows', screen: 'メイン', state: '行と評価値バー', fixture: 'rows', url: APP, steps: then(open(MAIN_KIFU, 24), startAnalysis) },
  { id: 'main-book', screen: 'メイン', state: '定跡の手だけ（検討中）', fixture: 'book', url: APP, steps: then(open(MAIN_KIFU, 24), startAnalysis) },
  {
    id: 'main-sidebar-closed',
    screen: 'メイン',
    state: 'サイドバーを閉じる',
    fixture: 'normal',
    url: APP,
    steps: then(open(MAIN_KIFU, 24), async (page) => {
      await page.locator('[title^="サイドバーを閉じる"]').click();
      await settle(page);
    }),
  },
  { id: 'main-panes-widest', screen: 'メイン', state: 'サイドバーとドックを最大まで広げる', fixture: 'long', url: APP, steps: then(open(LONG_KIFU, 24), startAnalysis, dragEdges('far')) },
  { id: 'main-panes-narrowest', screen: 'メイン', state: 'サイドバーとドックを最小まで縮める', fixture: 'long', url: APP, steps: then(open(LONG_KIFU, 24), startAnalysis, dragEdges('near')) },
  { id: 'main-panes-narrowest-book', screen: 'メイン', state: '定跡のタブ・サイドバーとドックを最小まで縮める', fixture: 'bookTabLong', url: APP, steps: then(open(MAIN_KIFU, 24), openRecentBook, showDockTab('定跡'), dragEdges('near'), async (page) => {
      const visibleRows = await page.locator('.book-table').evaluate((table) => {
        const top = table.querySelector('thead').getBoundingClientRect().bottom;
        const bottom = table.getBoundingClientRect().top + table.clientHeight;
        return [...table.querySelectorAll('tbody tr')].filter((row) => {
          const rect = row.getBoundingClientRect();
          return rect.top >= top - 0.5 && rect.bottom <= bottom + 0.5;
        }).length;
      });
      if (visibleRows < 1) throw new Error('ドックを最小の高さにすると、定跡の指し手が1行も見えない');
    }) },
  {
    id: 'main-gote',
    screen: 'メイン',
    state: '後手視点',
    fixture: 'normal',
    url: APP,
    steps: then(open(MAIN_KIFU, 62), async (page) => {
      await page.locator('[title^="後手視点にする"]').click();
      await settle(page);
    }),
  },
  {
    id: 'kifu-fork',
    screen: '棋譜',
    state: '分岐メニュー',
    fixture: 'normal',
    url: APP,
    steps: then(open(MAIN_KIFU, 25), async (page) => {
      await page.locator('[title="分岐を選択"]').first().click();
      await settle(page);
    }),
  },
  {
    id: 'kifu-fork-actions',
    screen: '棋譜',
    state: '分岐の操作',
    fixture: 'normal',
    url: APP,
    steps: then(open(MAIN_KIFU, 25), async (page) => {
      await page.locator('[title="分岐を選択"]').first().click();
      await page.locator('.kifu-forkmenu__more').last().click();
      await settle(page);
    }),
  },
  {
    id: 'kifu-move-actions',
    screen: '棋譜',
    state: '指し手の操作',
    fixture: 'normal',
    url: APP,
    steps: then(open(MAIN_KIFU, 24), async (page) => {
      await page.locator('.kifu-row--active').click({ button: 'right' });
      await settle(page);
    }),
  },
  {
    id: 'kifu-comment',
    screen: '棋譜',
    state: 'コメント',
    fixture: 'normal',
    url: APP,
    steps: then(open(MAIN_KIFU, 24), openComment),
  },
  {
    id: 'kifu-comment-save-failed',
    screen: '棋譜',
    state: 'コメントの保存の失敗',
    fixture: 'saveBroken',
    url: APP,
    steps: then(open(MAIN_KIFU, 24), openComment, async (page) => {
      await page.locator('.live-md__editor').pressSequentially('歩を突く。');
      await page.locator('.kifu-comment-note__errorHead').waitFor({ timeout: 5000 });
      await settle(page);
    }),
  },
  {
    id: 'kifu-comment-moved',
    screen: '棋譜',
    state: 'コメントの付箋の移動と、大きさの変更',
    fixture: 'normal',
    url: APP,
    steps: then(open(MAIN_KIFU, 24), openComment, async (page) => {
      await dragBy(page, '.floating-note__drag-area', -200, -40);
      await dragBy(page, '.floating-note__resize--se', 80, 60);
      await settle(page);
    }),
  },
  {
    id: 'engine-detail',
    screen: '検討',
    state: '起動失敗の詳細',
    fixture: 'error',
    url: APP,
    steps: then(open(MAIN_KIFU, 24), async (page) => {
      const b = page.locator('.analysis-controls__status-text--button').first();
      if (await b.count()) await b.click();
      await settle(page);
    }),
  },
  {
    id: 'mate-result',
    screen: '検討',
    state: '詰み探索の結果',
    fixture: 'normal',
    url: APP,
    steps: then(open(MAIN_KIFU, 106), async (page) => {
      await page.locator('[title^="詰み探索"]').click();
      await settle(page, 900);
    }),
  },
  {
    id: 'book-empty',
    screen: '定跡',
    state: '空',
    fixture: 'bookTab',
    url: APP,
    steps: open(MAIN_KIFU),
  },
  {
    id: 'book-rows',
    screen: '定跡',
    state: '通常',
    fixture: 'bookTab',
    url: APP,
    steps: then(open(MAIN_KIFU), async (page) => {
      await page.locator('.book-empty__item').first().click();
      await settle(page, 600);
    }),
  },
  { id: 'tree-menu', screen: 'ファイルツリー', state: 'メニュー', fixture: 'normal', url: APP, steps: async (page) => {
      await page.locator('.node-box').filter({ hasText: '角換わり.kif' }).first().click({ button: 'right' });
      await settle(page);
    } },
  ...[
    ['tree-reveal-error', 'revealBroken', MAIN_KIFU, '通常'],
    ['tree-reveal-error-long', 'revealBrokenLong', LONG_KIFU, '長い文字'],
  ].map(([id, fixture, kifu, state]) => ({
    id,
    screen: '場所を開けなかった通知',
    state,
    fixture,
    url: APP,
    steps: then(open(kifu, 24), async (page) => {
      await page.locator('.node-box').filter({ hasText: '.kif' }).last().click({ button: 'right' });
      await settle(page);
      await page.locator('.context-menu__item', { hasText: '場所を開く' }).click();
      await settle(page);
    }),
  })),
  { id: 'kifu-read-error', screen: '棋譜の読み込み失敗', state: '失敗', fixture: 'kifuBroken', url: APP, steps: async (page) => {
      await clickNode(page, '角換わり.kif');
      await settle(page, 500);
    } },

  { id: 'settings-workspace', screen: '設定 › ワークスペース', state: '通常', fixture: 'normal', url: modal('settings', { tab: 'workspace' }) },
  { id: 'settings-workspace-long', screen: '設定 › ワークスペース', state: '長い文字', fixture: 'long', url: modal('settings', { tab: 'workspace' }) },
  { id: 'settings-workspace-watch-lost', screen: '設定 › ワークスペース', state: '監視が拾えていない', fixture: 'watchLost', url: modal('settings', { tab: 'workspace' }) },
  { id: 'settings-workspace-watch-lost-index', screen: '設定 › ワークスペース', state: '監視が拾えていない・索引にも具合', fixture: 'watchLostIndexBroken', url: modal('settings', { tab: 'workspace' }) },
  { id: 'settings-workspace-error', screen: '設定 › ワークスペース', state: '失敗', fixture: 'error', url: modal('settings', { tab: 'workspace' }) },
  { id: 'settings-engine-folder', screen: '設定 › エンジン', state: 'エンジンのフォルダを開く', fixture: 'normal', url: modal('settings', { tab: 'engine' }), steps: openEngineFolder },
  { id: 'settings-engine-folder-long', screen: '設定 › エンジン', state: 'エンジンのフォルダを開く・長い文字', fixture: 'long', url: modal('settings', { tab: 'engine' }), steps: openEngineFolder },
  { id: 'settings-engine-folder-many', screen: '設定 › エンジン', state: 'エンジンのフォルダを開く・プリセットが多い', fixture: 'many', url: modal('settings', { tab: 'engine' }), steps: openEngineFolder },
  { id: 'settings-engine', screen: '設定 › エンジン', state: '通常', fixture: 'normal', url: modal('settings', { tab: 'engine' }) },
  { id: 'settings-engine-long', screen: '設定 › エンジン', state: '長い文字', fixture: 'long', url: modal('settings', { tab: 'engine' }) },
  { id: 'settings-engine-many', screen: '設定 › エンジン', state: 'プリセットが多い', fixture: 'many', url: modal('settings', { tab: 'engine' }) },
  { id: 'settings-engine-empty', screen: '設定 › エンジン', state: '空', fixture: 'empty', url: modal('settings', { tab: 'engine' }) },
  { id: 'settings-engine-error', screen: '設定 › エンジン', state: '失敗', fixture: 'error', url: modal('settings', { tab: 'engine' }) },
  { id: 'settings-update', screen: '設定 › アプリの更新', state: '通常', fixture: 'normal', url: modal('settings', { tab: 'update' }) },
  { id: 'settings-display', screen: '設定 › 表示', state: '通常', fixture: 'normal', url: modal('settings', { tab: 'display' }) },
  { id: 'settings-keybindings', screen: '設定 › キーの割り当て', state: '通常', fixture: 'normal', url: modal('settings', { tab: 'keybindings' }) },
  { id: 'settings-keybindings-changed', screen: '設定 › キーの割り当て', state: '変更済み', fixture: 'keysChanged', url: modal('settings', { tab: 'keybindings' }) },
  { id: 'settings-keybindings-error', screen: '設定 › キーの割り当て', state: '失敗', fixture: 'keysBroken', url: modal('settings', { tab: 'keybindings' }) },
  {
    id: 'settings-keybindings-search',
    screen: '設定 › キーの割り当て',
    state: '検索',
    fixture: 'normal',
    url: modal('settings', { tab: 'keybindings' }),
    steps: async (page) => {
      await page.locator('input[type="search"]').fill('検索');
      await settle(page, 200);
    },
  },
  {
    id: 'keybinding-dialog',
    screen: 'キーを変更',
    state: '置き換える',
    fixture: 'normal',
    url: modal('settings', { tab: 'keybindings' }),
    steps: async (page) => {
      await press(page, '[aria-label="「次の手」の → を変更"]');
      await settle(page, 200);
      await page.keyboard.press('End');
      await settle(page, 200);
    },
  },
  {
    id: 'keybinding-dialog-refused',
    screen: 'キーを追加',
    state: '割り当てられない',
    fixture: 'normal',
    url: modal('settings', { tab: 'keybindings' }),
    steps: async (page) => {
      await press(page, '[aria-label="「検討を開始・中断する」にキーを追加"]');
      await settle(page, 200);
      await page.keyboard.press('Meta+q');
      await settle(page, 200);
    },
  },
  {
    id: 'keybindings-reset-all',
    screen: 'すべて初期値に戻す',
    state: '確認',
    fixture: 'keysChanged',
    url: modal('settings', { tab: 'keybindings' }),
    steps: async (page) => {
      await press(page, 'button:has-text("すべて初期値に戻す")');
      await settle(page, 200);
    },
  },
  {
    id: 'preset-dialog',
    screen: 'プリセット編集',
    state: '通常',
    fixture: 'normal',
    url: modal('settings', { tab: 'engine' }),
    steps: async (page) => {
      await page.locator('[aria-label$="」を編集"]').first().click();
      await settle(page, 700);
    },
  },
  {
    id: 'preset-dialog-long',
    screen: 'プリセット編集',
    state: '長い文字',
    fixture: 'long',
    url: modal('settings', { tab: 'engine' }),
    steps: async (page) => {
      await page.locator('[aria-label$="」を編集"]').first().click();
      await settle(page, 700);
    },
  },
  {
    id: 'preset-dialog-unsaved',
    screen: 'プリセット編集',
    state: '保存していない変更の確認',
    fixture: 'normal',
    url: modal('settings', { tab: 'engine' }),
    steps: async (page) => {
      await page.locator('[aria-label$="」を編集"]').first().click();
      await settle(page, 700);
      await page.locator('[aria-label="プリセットの名前"]').fill('変更した名前');
      await press(page, '[aria-label="編集を閉じる"]');
      await settle(page, 200);
    },
  },
  {
    id: 'preset-dialog-error',
    screen: 'プリセット編集',
    state: '失敗',
    fixture: 'error',
    url: modal('settings', { tab: 'engine' }),
    steps: async (page) => {
      const b = page.locator('[aria-label$="」を編集"]').first();
      if (await b.isEnabled()) await b.click();
      await settle(page, 700);
    },
  },

  { id: 'promotion', screen: 'メイン', state: '成るかを選ぶ', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU, 8), async (page) => {
      await page.locator('.square[data-x="7"][data-y="7"]').click();
      await page.locator('.square[data-x="2"][data-y="2"]').click();
      await settle(page, 400);
    }) },

  { id: 'file-search', screen: '棋譜検索', state: '通常', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU, 24), openKifuSearch, searchKifu('佐藤')) },
  { id: 'file-search-word', screen: '棋譜検索', state: '語を入力していない', fixture: 'normal', url: modal('file-search') },
  { id: 'file-search-none', screen: '棋譜検索', state: '0件', fixture: 'normal', url: modal('file-search'), steps: searchKifu('佐藤 振り飛車') },
  { id: 'file-search-long', screen: '棋譜検索', state: '長い文字', fixture: 'long', url: modal('file-search'), steps: searchKifu('全国') },
  { id: 'file-search-loading', screen: '棋譜検索', state: '読み込み中', fixture: 'headersLoading', url: modal('file-search'), steps: searchKifu('角換わり') },
  { id: 'file-search-partial', screen: '棋譜検索', state: '一部を読み取れない', fixture: 'headersPartial', url: modal('file-search'), steps: searchKifu('佐藤', 'ArrowDown') },
  { id: 'file-search-error', screen: '棋譜検索', state: '情報を取得できない', fixture: 'headersBroken', url: modal('file-search'), steps: searchKifu('角換わり') },
  { id: 'position-search', screen: '局面検索', state: '通常', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU, 24), openPositionSearch) },
  { id: 'position-search-long', screen: '局面検索', state: '長い文字', fixture: 'long', url: APP, steps: then(open(LONG_KIFU, 24), openPositionSearch) },
  { id: 'position-search-error', screen: '局面検索', state: '失敗', fixture: 'error', url: APP, steps: then(open(MAIN_KIFU, 24), openPositionSearch) },
  { id: 'position-search-watch-lost', screen: '局面検索', state: '監視が拾えていない', fixture: 'watchLost', url: APP, steps: then(open(MAIN_KIFU, 24), openPositionSearch) },
  { id: 'position-search-none', screen: '局面検索', state: '0件', fixture: 'searchNone', url: APP, steps: then(open(MAIN_KIFU, 24), openPositionSearch) },
  { id: 'position-search-partial', screen: '局面検索', state: '途中の失敗', fixture: 'searchBroken', url: APP, steps: then(open(MAIN_KIFU, 24), openPositionSearch) },
  { id: 'position-search-moved', screen: '局面検索', state: '盤の局面が変わった', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU, 24), openPositionSearch, (page) => page.keyboard.press('ArrowRight'), (page) => settle(page, 400)) },
  { id: 'wide-position-search', screen: '局面検索（盤を広くする）', state: '通常', fixture: 'normalWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), openPositionSearch) },
  { id: 'wide-position-search-long', screen: '局面検索（盤を広くする）', state: '長い文字', fixture: 'longWideBoard', url: APP, steps: then(open(LONG_KIFU, 24), openPositionSearch) },
  { id: 'wide-position-search-moved', screen: '局面検索（盤を広くする）', state: '盤の局面が変わった', fixture: 'normalWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), openPositionSearch, (page) => page.keyboard.press('ArrowRight'), (page) => settle(page, 400)) },
  { id: 'kifu-header', screen: '棋譜の情報', state: '通常', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU), openKifuHeader) },
  { id: 'kifu-header-long', screen: '棋譜の情報', state: '長い文字', fixture: 'long', url: APP, steps: then(open(LONG_KIFU), openKifuHeader) },
  { id: 'kifu-header-refused', screen: '棋譜の情報', state: '入力の断り', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU), openKifuHeader, async (page) => {
      await page.getByLabel('開始日時').fill('8月31日');
      await page.getByLabel('終了日時').fill('きのう');
      await press(page, page.getByRole('button', { name: '保存', exact: true }));
      await settle(page, 300);
    }) },
  { id: 'kifu-header-csa', screen: '棋譜の情報', state: 'CSA の棋譜', fixture: 'csa', url: APP, steps: then(open(['練習対局.csa']), openKifuHeader) },
  { id: 'kifu-header-failed', screen: '棋譜の情報', state: '保存の失敗', fixture: 'saveBroken', url: APP, steps: then(open(MAIN_KIFU), openKifuHeader, async (page) => {
      await page.getByLabel('棋戦').fill('研究会');
      await press(page, page.getByRole('button', { name: '保存', exact: true }));
      await settle(page, 300);
    }) },
  { id: 'game-start', screen: '対局を始める', state: '今の局面', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU), async (page) => {
      await press(page, '.app-header button:has-text("対局を始める")');
      await settle(page, 400);
    }) },
  { id: 'game-start-handicap', screen: '対局を始める', state: '手合割の局面を盤に表示', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU, 24), async (page) => {
      await press(page, '.app-header button:has-text("対局を始める")');
      await settle(page, 400);
      await openSelect('game-start-position')(page);
      await press(page, page.getByRole('option', { name: '二枚落ち', exact: true }));
      await settle(page, 300);
    }) },
  { id: 'game-start-empty', screen: '対局を始める', state: '棋譜を開いていない', fixture: 'normal', url: modal('game-start') },
  { id: 'play-idle', screen: '対局のタブ', state: '対局なし', fixture: 'normal', url: `${APP}?dock=play`, steps: open(MAIN_KIFU) },
  { id: 'play-starting', screen: '対局のタブ', state: '始めている', fixture: 'gameStarting', url: APP, steps: then(open(MAIN_KIFU), startGame) },
  { id: 'play-starting-welcome', screen: '対局のタブ', state: '棋譜を開いていない所から始めている', fixture: 'gameStarting', url: APP, steps: startGame },
  { id: 'play-failed', screen: '対局のタブ', state: '始められなかった', fixture: 'gameFailed', url: APP, steps: then(open(MAIN_KIFU), startGame) },
  { id: 'play-create-failed', screen: '対局のタブ', state: '記録先に棋譜を作れなかった', fixture: 'gameCreateFailed', url: APP, steps: then(open(MAIN_KIFU), startGame) },
  { id: 'play-live', screen: '対局のタブ', state: '対局中（盤は別の棋譜）', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU), startGame, gameTurn) },
  { id: 'play-over', screen: '対局のタブ', state: '終局の結果（投了）', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU), startGame, gameTurn, gameOver) },
  { id: 'play-over-closed', screen: '対局のタブ', state: '結果を閉じた後', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU), startGame, gameTurn, gameOver, async (page) => {
      await press(page, page.getByRole('button', { name: '結果を閉じる' }));
      await settle(page, 300);
    }) },
  { id: 'wide-dock-book-game', screen: 'ドックの右端（盤を広くする）', state: '定跡のタブ・長い名前・対局中・検討中', fixture: 'bookTabLongWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), openRecentBook, startAnalysis, startGame, gameTurn, showDockTab('定跡')) },
  { id: 'wide-dock-analysis-game', screen: 'ドックの右端（盤を広くする）', state: '検討のタブ・対局中・検討していない', fixture: 'normalWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), startGame, gameTurn, showDockTab('検討')) },
  { id: 'dock-actions-book-panel', screen: 'ドックの右端', state: '定跡のタブ・対局中・局面検索のパネル', fixture: 'bookTabLong', url: APP, steps: then(open(MAIN_KIFU, 24), openRecentBook, startGame, gameTurn, showDockTab('定跡'), openPositionSearch) },
  { id: 'wide-play-over-search', screen: '対局のタブ（盤を広くする）', state: '局面検索のパネルを開いたまま終局', fixture: 'normalWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), startGame, gameTurn, openPositionSearch, gameOver) },
  { id: 'wide-play-over-save', screen: '対局のタブ（盤を広くする）', state: '局面の保存のパネルを開いたまま終局', fixture: 'normalWideBoard', url: APP, steps: then(open(MAIN_KIFU, 30), startGame, gameTurn, openPositionSave, gameOver) },
  { id: 'dock-actions-analysis-game', screen: 'ドックの右端', state: '検討のタブ・対局中・検討中', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU, 24), startAnalysis, startGame, gameTurn, showDockTab('検討')) },
  {
    id: 'dock-actions-book-game',
    screen: 'ドックの右端',
    state: '定跡のタブ・長い名前・対局中・検討中',
    fixture: 'bookTabLong',
    url: APP,
    steps: then(open(MAIN_KIFU, 24), openRecentBook, startAnalysis, startGame, gameTurn, showDockTab('定跡')),
  },
  { id: 'trend-engines', screen: '推移のタブ', state: 'エンジン同士の棋譜（線2本）', fixture: 'eval', url: `${APP}?dock=trend`, steps: open(['エンジン同士の対局.kif'], 62) },
  { id: 'trend-human', screen: '推移のタブ', state: '人対エンジンの棋譜（線1本）', fixture: 'eval', url: `${APP}?dock=trend`, steps: open(['エンジンとの対局.kif'], 62) },
  { id: 'trend-empty', screen: '推移のタブ', state: '評価値の無い棋譜', fixture: 'normal', url: `${APP}?dock=trend`, steps: open(MAIN_KIFU) },
  { id: 'trend-record-live', screen: '推移のタブ', state: '対局が始まったばかりの記録先（軸だけ）', fixture: 'gameOnBoard', url: APP, steps: then(clockScene({}), showDockTab('推移')) },
  { id: 'play-clock-main', screen: '駒台の脇の時計', state: '持ち時間の中', fixture: 'gameOnBoard', url: APP, steps: clockScene({ black: { mainMs: 252000, byoyomiMs: BYO }, white: { mainMs: 588000, byoyomiMs: BYO }, run: { main: 252000, byoyomi: BYO } }) },
  { id: 'play-clock-byoyomi', screen: '駒台の脇の時計', state: '秒読みの中', fixture: 'gameOnBoard', url: APP, steps: clockScene({ black: { mainMs: 0, byoyomiMs: BYO }, white: { mainMs: 0, byoyomiMs: BYO }, run: { main: 0, byoyomi: 23000 } }) },
  { id: 'play-clock-urgent', screen: '駒台の脇の時計', state: '残り10秒以下', fixture: 'gameOnBoard', url: APP, steps: clockScene({ black: { mainMs: 0, byoyomiMs: BYO }, white: { mainMs: 0, byoyomiMs: BYO }, run: { main: 0, byoyomi: 7000 } }) },
  { id: 'play-clock-flipped', screen: '駒台の脇の時計', state: '後手を手前にした盤', fixture: 'gameOnBoard', url: APP, steps: clockScene({ black: { mainMs: 252000, byoyomiMs: BYO }, white: { mainMs: 588000, byoyomiMs: BYO }, run: { main: 252000, byoyomi: BYO }, flip: true }) },
  { id: 'play-clock-waiting', screen: '駒台の脇の時計', state: '時計がまだ届いていない', fixture: 'gameOnBoard', url: APP, steps: clockScene({}) },
  { id: 'play-clock-long', screen: '駒台の脇の時計', state: '1時間以上・秒読みなし', fixture: 'gameOnBoard', url: APP, steps: clockScene({ blackName: '研究会の先手', black: { mainMs: 5320000, byoyomiMs: 0 }, white: { mainMs: 7200000, byoyomiMs: 0 }, run: { main: 5320000, byoyomi: 0 } }) },
  { id: 'game-start-refused', screen: '対局を始める', state: '入力の断り', fixture: 'normal', url: modal('game-start'), steps: async (page) => {
      await page.getByLabel('秒読み（秒）', { exact: true }).fill('0');
      await page.getByLabel('☗先手の名前', { exact: true }).fill('あ'.repeat(43));
      await settle(page, 300);
    } },
  { id: 'game-start-typing', screen: '対局を始める', state: '打っている途中', fixture: 'normal', url: modal('game-start'), steps: async (page) => {
      const tops = (label) =>
        page.getByLabel(label, { exact: true }).evaluate((input) => ({
          input: Math.round(input.getBoundingClientRect().top),
          card: Math.round(input.closest('.side-panel').getBoundingClientRect().top),
        }));
      for (const [label, values] of [
        ['☗先手の名前', ['あ', 'あああああ', 'あ'.repeat(43)]],
        ['秒読み（秒）', ['3', '0']],
      ]) {
        const before = await tops(label);
        for (const value of values) {
          await page.getByLabel(label, { exact: true }).fill(value);
          await settle(page, 200);
          const after = await tops(label);
          if (after.input !== before.input || after.card !== before.card) {
            throw new Error(`「${label}」に ${value.length} 字を打つと動いた: ${JSON.stringify({ before, after })}`);
          }
        }
      }
    } },
  { id: 'study-positions', screen: '課題局面', state: '通常', fixture: 'normal', url: modal('study-positions') },
  { id: 'study-positions-long', screen: '課題局面', state: '長い文字', fixture: 'long', url: modal('study-positions') },
  { id: 'study-positions-hands', screen: '課題局面', state: '持ち駒が全種類', fixture: 'studyHands', url: modal('study-positions') },
  { id: 'study-positions-unreadable', screen: '課題局面', state: '局面を読み取れない', fixture: 'studyUnreadable', url: modal('study-positions') },
  { id: 'study-positions-empty', screen: '課題局面', state: '空', fixture: 'empty', url: modal('study-positions') },
  { id: 'study-save', screen: '局面を保存', state: '通常', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU, 30), async (page) => {
      await page.locator('[title^="局面を保存"]').click();
      await settle(page, 700);
    }) },
  { id: 'create-file', screen: '棋譜を作成', state: '盤で組む', fixture: 'normal', url: modal('create-file', { tab: 'create', dir: ROOT }) },
  { id: 'create-illegal', screen: '棋譜を作成', state: '規則に反する配置', fixture: 'normal', url: modal('create-file', { tab: 'create', dir: ROOT }), steps: async (page) => {
      await page.locator('.pos-editor__square[data-x="2"][data-y="7"]').click();
      await page.locator('.pos-editor__square[data-x="7"][data-y="6"]').click();
      await settle(page, 300);
    } },
  { id: 'create-picker', screen: '棋譜を作成', state: '課題局面から', fixture: 'long', url: modal('create-file', { tab: 'create', dir: ROOT }), steps: async (page) => {
      await press(page, page.getByRole('button', { name: '課題局面から選択' }));
      await settle(page, 500);
    } },
  { id: 'create-picker-down', screen: '棋譜を作成', state: '課題局面から・↓ で一覧の下へ', fixture: 'many', url: modal('create-file', { tab: 'create', dir: ROOT }), steps: async (page) => {
      await press(page, page.getByRole('button', { name: '課題局面から選択' }));
      await settle(page, 500);
      for (let i = 0; i < 20; i += 1) await page.keyboard.press('ArrowDown');
      await settle(page, 300);
    } },
  { id: 'create-folder-list', screen: '棋譜を作成', state: '保存先の一覧（96 個、最近使った場所）', fixture: 'folders', url: modal('create-file', { tab: 'create', dir: ROOT }), steps: openSelect('pos-editor-dir') },
  { id: 'create-folder-search', screen: '棋譜を作成', state: '保存先を打って絞り込む', fixture: 'folders', url: modal('create-file', { tab: 'create', dir: ROOT }), steps: async (page) => {
    await press(page, '#pos-editor-dir');
    await page.keyboard.type('ウォ 12');
    await settle(page, 300);
  } },
  { id: 'import-file', screen: '棋譜を作成', state: '貼り付け', fixture: 'normal', url: modal('create-file', { tab: 'import', dir: ROOT }) },
  { id: 'import-read', screen: '棋譜を作成', state: '貼り付けて読めた', fixture: 'normal', url: modal('create-file', { tab: 'import', dir: ROOT }), steps: async (page) => {
      await page.locator('#kifu-import-raw').fill(FIXTURES.normal.kifuDefault);
      await settle(page, 400);
    } },
  { id: 'import-broken', screen: '棋譜を作成', state: '貼り付けて読めない', fixture: 'normal', url: modal('create-file', { tab: 'import', dir: ROOT }), steps: async (page) => {
      await page.locator('#kifu-import-raw').fill('{ これは JSON ではない');
      await settle(page, 400);
    } },
  { id: 'create-study', screen: '棋譜を作成', state: '課題局面の一覧から', fixture: 'normal', url: modal('create-file', { sfen: STUDY_SFEN, returnTo: 'study-positions' }) },
  { id: 'create-edited', screen: '棋譜を作成', state: '持ち駒がある、駒を選択している', fixture: 'normal', url: modal('create-file', { tab: 'create', dir: ROOT }), steps: async (page) => {
      for (const [x, y] of [[8, 8], [2, 2], [8, 7], [8, 3], [2, 8]]) {
        await page.locator(`.pos-editor__square[data-x="${x}"][data-y="${y}"]`).click();
      }
      await settle(page, 300);
    } },
  { id: 'create-leave', screen: '棋譜を作成', state: '作成をやめる確認', fixture: 'normal', url: modal('create-file', { tab: 'create', dir: ROOT }), steps: async (page) => {
      await page.getByRole('radio', { name: '後手番' }).click();
      await page.locator('.pos-editor').getByRole('button', { name: 'キャンセル' }).click();
      await settle(page, 300);
    } },
  { id: 'create-name-taken', screen: '棋譜を作成', state: '同じ名前の棋譜がある', fixture: 'conflict', url: modal('create-file', { tab: 'create', dir: ROOT }), steps: fillCreate },
  { id: 'create-failed', screen: '棋譜を作成', state: '作成の失敗', fixture: 'createBroken', url: modal('create-file', { tab: 'create', dir: ROOT }), steps: fillCreate },
  { id: 'study-save-error', screen: '局面を保存', state: '保存の失敗', fixture: 'studySaveBroken', url: APP, steps: then(open(MAIN_KIFU, 30), async (page) => {
      await page.locator('[title^="局面を保存"]').click();
      await settle(page, 700);
      await page.getByLabel('タイトル').fill('角換わり腰掛け銀の分かれ');
      await page.getByRole('button', { name: '保存', exact: true }).click();
      await settle(page, 300);
    }) },
  { id: 'wide-study-save', screen: '局面を保存（盤を広くする）', state: '通常', fixture: 'normalWideBoard', url: APP, steps: then(open(MAIN_KIFU, 30), async (page) => {
      await page.locator('[title^="局面を保存"]').click();
      await settle(page, 700);
    }) },
  { id: 'study-edit', screen: '局面を保存', state: '編集', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU, 30), async (page) => {
      await page.locator('[title^="局面を保存"]').click();
      await settle(page, 700);
      await page.getByLabel('タイトル').fill('角換わり腰掛け銀の分かれ');
      await page.getByLabel('メモ').fill('▲３六歩と▲５六銀の分かれ目。');
      await page.getByRole('button', { name: '保存', exact: true }).click();
      await settle(page, 300);
      await page.locator('[title^="課題局面を編集"]').click();
      await settle(page, 700);
    }) },
  { id: 'study-tags', screen: '課題局面', state: 'タグで絞り込む', fixture: 'long', url: modal('study-positions'), steps: async (page) => {
      await page.getByRole('button', { name: /^タグ/ }).click();
      await page.getByRole('menuitemcheckbox').first().click();
      await settle(page, 300);
    } },
  { id: 'study-states', screen: '課題局面', state: '状態を選択する', fixture: 'many', url: modal('study-positions'), steps: async (page) => {
      await page.getByRole('button', { name: /^状態/ }).click();
      await settle(page, 300);
    } },
  { id: 'study-none', screen: '課題局面', state: '絞り込みの0件', fixture: 'normal', url: modal('study-positions'), steps: async (page) => {
      await page.getByLabel('課題局面を検索').fill('右玉');
      await settle(page, 300);
    } },
  { id: 'study-loading', screen: '課題局面', state: '読み込み中', fixture: 'studyLoading', url: modal('study-positions') },
  { id: 'study-broken', screen: '課題局面', state: '読み込みの失敗', fixture: 'studyBroken', url: modal('study-positions') },
  { id: 'study-all-kifu', screen: '課題局面', state: '棋譜をすべて表示', fixture: 'long', url: modal('study-positions'), steps: async (page) => {
      await settle(page, 400);
      await page.getByRole('button', { name: 'すべて表示' }).click();
      await settle(page, 300);
    } },
  { id: 'study-change', screen: '課題局面', state: '編集', fixture: 'long', url: modal('study-positions'), steps: async (page) => {
      await page.getByRole('button', { name: '編集' }).click();
      await settle(page, 300);
    } },
  { id: 'study-change-error', screen: '課題局面', state: '編集の失敗', fixture: 'studySaveBroken', url: modal('study-positions'), steps: async (page) => {
      await page.getByRole('button', { name: '編集' }).click();
      await page.getByRole('button', { name: '保存' }).click();
      await settle(page, 300);
    } },
  { id: 'study-delete-error', screen: '課題局面', state: '削除の失敗', fixture: 'studySaveBroken', url: modal('study-positions'), steps: async (page) => {
      await page.getByRole('button', { name: '削除' }).click();
      await page.getByRole('dialog', { name: /削除しますか/ }).getByRole('button', { name: '削除', exact: true }).click();
      await settle(page, 300);
    } },
  { id: 'file-conflict', screen: '名前の衝突', state: '通常', fixture: 'conflict', url: APP, steps: async (page) => {
      await page.locator('.node-box').filter({ hasText: '角換わり.kif' }).first().click({ button: 'right' });
      await page.locator('.context-menu__item', { hasText: '名前' }).click();
      await settle(page, 300);
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.insertText('相掛かり.kif');
      await page.keyboard.press('Enter');
      await settle(page, 500);
    } },
  { id: 'file-conflict-again', screen: '名前の衝突', state: '別の名前も使用されている', fixture: 'conflict', url: APP, steps: renameTwice },
  { id: 'file-delete', screen: '削除の確認', state: '棋譜', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU, 24), askDelete('角換わり.kif')) },
  { id: 'file-delete-folder', screen: '削除の確認', state: 'フォルダ・長い名前', fixture: 'long', url: APP, steps: askDelete('全国アマチュア将棋選手権大会') },
  { id: 'notice-one', screen: '通知のバー', state: '1件', fixture: 'watchLost', url: APP, steps: open(MAIN_KIFU, 24) },
  { id: 'notice-many', screen: '通知のバー', state: '3件以上', fixture: 'notices', url: APP, steps: then(open(MAIN_KIFU, 24)) },
  { id: 'notice-many-open', screen: '通知のバー', state: '3件以上・全部を表示', fixture: 'notices', url: APP, steps: then(open(MAIN_KIFU, 24), expandNotices) },
  { id: 'notice-details', screen: '通知のバー', state: '詳細を表示', fixture: 'notices', url: APP, steps: then(open(MAIN_KIFU, 24), async (page) => {
      await page.getByRole('button', { name: '詳細' }).first().click();
      await settle(page, 200);
    }) },
  { id: 'notice-start', screen: '通知のバー', state: '棋譜を開いていない', fixture: 'notices', url: APP },
  { id: 'notice-settings', screen: '通知のバー', state: '設定', fixture: 'notices', url: modal('settings', { tab: 'engine' }) },
  { id: 'notice-create', screen: '通知のバー', state: '棋譜を作成', fixture: 'notices', url: modal('create-file', { tab: 'create', dir: ROOT }) },
  { id: 'notice-panel', screen: '通知のバー', state: '局面検索のパネル', fixture: 'notices', url: APP, steps: then(open(MAIN_KIFU, 24), openPositionSearch) },
  { id: 'notice-passing', screen: '自動で閉じる通知', state: '通常', fixture: 'normal', url: APP, steps: then(open(MAIN_KIFU, 30), savePosition) },
  { id: 'notice-passing-band', screen: '自動で閉じる通知', state: '通知のバーがある', fixture: 'notices', url: APP, steps: then(open(MAIN_KIFU, 30), savePosition) },
  { id: 'notice-update-panel', screen: '通知のバー', state: '更新のバーと同時・局面検索のパネル', fixture: 'noticesUpdate', url: APP, steps: then(open(MAIN_KIFU, 24), openPositionSearch) },
  { id: 'notice-comment-expanded', screen: '通知のバー', state: 'コメントの付箋を開いた後に、バーを広げた', fixture: 'notices', url: APP, steps: then(open(MAIN_KIFU, 24), openComment, expandNotices) },
  { id: 'wide-notice-comment', screen: '通知のバー（盤を広くする）', state: 'コメントの付箋', fixture: 'noticesWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), openComment) },
  { id: 'wide-notice', screen: '通知のバー（盤を広くする）', state: '3件以上', fixture: 'noticesWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24)) },
  { id: 'wide-notice-panel', screen: '通知のバー（盤を広くする）', state: '局面検索のパネル', fixture: 'noticesWideBoard', url: APP, steps: then(open(MAIN_KIFU, 24), openPositionSearch) },
  { id: 'wide-notice-passing', screen: '自動で閉じる通知（盤を広くする）', state: '通常', fixture: 'normalWideBoard', url: APP, steps: then(open(MAIN_KIFU, 30), savePosition) },
  { id: 'updater-notice', screen: '更新のカード', state: '通知のバーがある', fixture: 'noticesUpdate', url: APP, steps: open(MAIN_KIFU) },
  { id: 'updater', screen: '更新のカード', state: '通常', fixture: 'update', url: APP, steps: open(MAIN_KIFU) },
  { id: 'updater-error', screen: '更新のカード', state: '失敗', fixture: 'updateBroken', url: APP, steps: then(open(MAIN_KIFU), async (page) => {
      await press(page, page.getByRole('button', { name: '今すぐ更新' }));
      await settle(page, 500);
    }) },
  ...SELECT_SCENARIOS,
  {
    id: 'select-game-start-black-long',
    screen: '対局を始める',
    state: '選択の一覧を開く・長い名前（#game-start-black）',
    fixture: 'long',
    url: modal('game-start'),
    steps: openSelect('game-start-black'),
  },
];

export { FIXTURES };
