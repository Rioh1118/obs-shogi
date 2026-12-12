// 画面 × 状態ごとの語と数。数は形を見せる見本（4,379局は利用者の例）。
//   word  待ちの語（短い語の規則: 「<対象>を読み込み中…」。対象が画面で分かるなら「読み込み中…」だけ）
//   count 添える数。total があれば「済 / 全」、なければ全体の数
//   elapsed 長引いたときの経過（数の無い待ち）
//   stop  長引いたときに出す中止の操作
//   form  置き方: button（ボタンの中）/ row（行の中）/ area（領域の真ん中）
window.__SCREENS__ = {
  search: {
    form: 'row',
    short: { word: '対局の情報を読み込み中…', count: { done: null, total: 4379, unit: '局' } },
    long: { word: '対局の情報を読み込み中…', count: { done: 1203, total: 4379, unit: '局' } },
  },
  board: {
    form: 'area',
    short: { word: '棋譜を読み込み中…' },
    long: { word: '棋譜を読み込み中…', elapsed: '12秒', stop: '中止' },
  },
  settings: {
    form: 'area',
    short: { word: 'プリセットを読み込み中…' },
  },
  save: {
    form: 'button',
    short: { word: '保存中…', idle: '保存' },
  },
};
