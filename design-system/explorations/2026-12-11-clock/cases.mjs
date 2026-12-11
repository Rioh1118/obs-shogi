// 対局の時計を見比べる1枚（compare/）に渡す中身。下敷きは製品の撮影（capture-bases.mjs）、時計だけを描く
import { buildFrame } from './build.mjs';

export { buildFrame };

export const TITLE = '対局の時計を見比べる';
export const ROUND = 'clock-1b';
export const RECOMMEND = 'b';
export const START = { screen: 'play', state: 'byoyomi', size: '1464x917', theme: 'dark' };
export const SIZES = ['1600x1000', '1464x917', '1280x720', '1024x640'];
export const SIZE_LABELS = { '1600x1000': '大きい画面の起動時', '1464x917': '14インチの起動時', '1280x720': '小さめ', '1024x640': '最小' };
export const THEMES = [['dark', '暗い']];
export const SCREENS = [['play', '対局中の画面']];
export const STATES = [
  ['main', '持ち時間の中'],
  ['byoyomi', '秒読みの中'],
  ['urgent', '残り10秒以下'],
  ['waiting', '時計がまだ届いていない'],
  ['long', '長い名前・1時間以上・秒読みなし'],
  ['elsewhere', '盤が別の棋譜'],
];
export const SKIP = {};
export const NOW = {
  play: {
    main: 'play-clock-main',
    byoyomi: 'play-clock-byoyomi',
    urgent: 'play-clock-urgent',
    waiting: 'play-clock-waiting',
    long: 'play-clock-long',
    elsewhere: 'play-live',
  },
};
export const NOW_MISSING = {};

export const CASES = [
  { id: 'now', tag: '今', short: '今の画面', one: 'PR #841 の対局の行。13px の等幅で、持ち時間と秒読みを同じ大きさで並べる' },
  {
    id: 'a',
    tag: 'A',
    short: 'A 行のまま、減る数字を大きく',
    one: '置き場は今の行（高さ 44px）。減っている数字を1つに決めて 18px の sans の等幅数字で出し、持ち時間を使い切ったら秒読みの残りがその場所に入る。名前は小さく淡く',
    give: '行が 12px 高くなり、ドックがそのぶん低くなる。名前は今と同じく駒台の上と2か所に出る',
  },
  {
    id: 'b',
    tag: 'B',
    short: 'B 駒台の脇に置く',
    one: '行を消し、時計を駒台の脇（ステージの左右の列の空き）に置く。名前は駒台の上の名前に任せて、数字だけを 24px で出す。盤が別の棋譜を開いている間も同じ場所に置き、対局者名を添える',
    give: '「記録先を開く」は対局のタブだけになる。最小の窓では数字を 20px に落とす。ADR-0011 決定2 と clock.md の「盤の枠の中に置かない」を直す',
  },
  {
    id: 'c',
    tag: 'C',
    short: 'C 対局時計の帯',
    one: '置き場は今の行（高さ 52px）。行を真ん中で2つに割り、数字が向き合う。手番の側は名前と数字のまわりを塗る。数字は 24px の等幅（DS の計る数の書体）',
    give: '行が 20px 高く、ドックがそのぶん低くなる。名前は2か所に出る',
  },
];
