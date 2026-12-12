// 待ちの表示を見比べる1枚（compare/）に渡す中身。下敷きは製品の撮影（capture-bases.mjs）、待ちの表示だけを描く
import { buildFrame } from './build.mjs';

export { buildFrame };

export const TITLE = '待ちの表示を見比べる';
export const ROUND = 'spinner-1';
export const RECOMMEND = 'a';
export const START = { screen: 'board', state: 'short', size: '1280x720', theme: 'dark' };
export const SIZES = ['1464x917', '1280x720', '1024x640'];
export const SIZE_LABELS = { '1464x917': '14インチの起動時', '1280x720': '小さめ', '1024x640': '最小' };
export const THEMES = [['dark', '暗い']];
export const SCREENS = [
  ['search', '棋譜検索（行の中）'],
  ['board', '盤（領域の真ん中）'],
  ['settings', '設定のタブ（領域の真ん中）'],
  ['save', '保存のボタン（ボタンの中）'],
];
export const STATES = [
  ['short', '待ち始め'],
  ['long', '長引いた（数が進む・中止を出す）'],
  ['reduce', '動きを減らす設定'],
];
// 長引いた形は、数か中止の操作がある画面だけ。設定のタブとボタンは待ち始めと同じ
export const SKIP = { settings: ['long'], save: ['long'] };
// 今の製品は案の「今」（cur）で見せる。待ちの状態は見本データの撮影（screens/scenarios.mjs）に無いので、
// capture-bases.mjs が応答を止めて撮った。ds:compare は今の撮影を1件以上求めるので、盤の読み終わった画面を
// 撮らせている。見比べる1枚には出ない
export const NOW = { board: { short: 'main-idle' } };
export const NOW_MISSING = {};

export const CASES = [
  {
    id: 'cur',
    tag: '今',
    short: '今の製品',
    one: '待ちは語だけ（「読み込み中…」「対局の情報を読み込んでいます（N局）。…」）。盤は読み込みの間ようこその画面のまま。ボタンは「保存中…」に変わり、半透明になる。待ちの動きは製品に5か所あり（回る輪が4、点が1）、周期は 0.8〜1.5秒でそろっていない',
  },
  {
    id: 'a',
    tag: 'A',
    short: 'A 細い輪を1つに揃える',
    one: '今の丸を整える王道。太さ 2px の輪に、回る弧を1つ。ボタンと行は 12px で語の左、領域は 24px で語の上。周期 0.8秒（今の Button と同じ）。動きを減らす設定では回らず、弧の明るさだけが往復する',
    give: '輪は「何かが回っている」以上を言わない。数が分かる待ちでも進み具合を見せられない',
  },
  {
    id: 'b',
    tag: 'B',
    short: 'B 区切りの線が流れる',
    one: '輪をやめ、2px の線にする。行は下の区切り線そのものに短い区間が流れ、ボタンは下の縁、領域は語の上に 160px の線。数の全体が分かる待ちは、流れる区間が進み具合の塗りに変わる。周期 1.4秒',
    give: '線は区切りの線や入力欄の下線と見分けにくい。止まった区間は「壊れた線」に見える。全体の数が要る',
  },
  {
    id: 'c',
    tag: 'C',
    short: 'C 語の「…」が灯る',
    one: '図形を足さない。語の末尾の「…」を3つの点にし、順に明るくする（今の起動画面の点と同じ 1.4秒）。領域では語を1段大きくして中心を持たせる。動きを減らす設定では、ただの「…」に戻る',
    give: '小さい。広い領域や盤の上では、動いていることに気づきにくい。点を区切りの省略（…）と取り違える',
  },
];
