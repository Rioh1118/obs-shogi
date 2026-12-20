import type { KeybindingScope } from "@/entities/keybinding/model/commands";
import {
  keyStrokeId,
  parseKeySequence,
  type KeyStroke,
} from "@/entities/keybinding/lib/keySequence";

/**
 * 固定のキー（部品の動き）。設定のタブの「固定のキー」の一覧と、記録のダイアログの「知らせる」に使う。
 *
 * 正本は `docs/spec/features/keybindings.md` の「固定のキー（部品の動き）」の表。レジストリの操作に付いた
 * 固定のキー（棋譜検索の ↓ など）はその操作の行に出すので、ここには載せない。それと「断る」キーは
 * `unassignable.ts` の `FIXED_KEYS` が持つ
 */
export type FixedKeyRow = {
  /** 場所（「ドックのタブ列」） */
  place: string;
  /** すること（「タブを移す」） */
  action: string;
  /** キー（ファイルに書く形）。1つのキーで出せない行は `null` で、`keysText` を文で出す */
  keys: readonly string[] | null;
  keysText?: string;
  /**
   * 「知らせる」キー。その受ける場所の操作に記録すると、フォーカスがこの部品にあるときは部品の動きになると知らせる。
   * `actions` はキーごとのすること
   */
  informs?: { scopes: readonly KeybindingScope[]; actions: Readonly<Record<string, string>> };
};

const WORKSPACE_AND_APP: readonly KeybindingScope[] = ["workspace", "app"];
const APP: readonly KeybindingScope[] = ["app"];

export const FIXED_KEY_ROWS: readonly FixedKeyRow[] = [
  {
    place: "すべてのダイアログ",
    action: "閉じる（最上位で、変換中でなく、内側が受けていないとき）",
    keys: ["escape"],
  },
  {
    place: "すべてのダイアログ",
    action: "フォーカスを移す。端で折り返す",
    keys: ["tab", "shift+tab"],
  },
  {
    place: "行の操作・分岐・手の操作のメニュー、エンジンの状態の詳細",
    action: "閉じる（最上位で、変換中でなく、内側が受けていないとき）",
    keys: ["escape"],
  },
  { place: "棋譜検索", action: "8行先・前、開く", keys: ["pagedown", "pageup", "enter"] },
  { place: "棋譜検索", action: "語を削除する（語が無ければ閉じる）", keys: ["escape"] },
  { place: "局面検索", action: "開く", keys: ["enter"] },
  {
    place: "課題局面の一覧",
    action: "検索欄・タグの欄の語を削除する（語が無ければ閉じる）。変換中は受けない",
    keys: ["escape"],
  },
  {
    place: "局面の編集",
    action: "優先の順に1つ（掴んだ駒を離す、課題局面のパネルから盤へ戻る、ほか）",
    keys: ["escape"],
  },
  {
    place: "局面の編集の課題局面のパネル",
    action: "下見を動かす、選ぶ",
    keys: ["down", "up", "enter"],
    informs: { scopes: APP, actions: { down: "下見を動かす", up: "下見を動かす", enter: "選ぶ" } },
  },
  {
    place: "棋譜の一覧",
    action: "前の手・次の手、いまの手の行の操作を開く",
    keys: ["up", "down", "[ContextMenu]", "shift+f10"],
    informs: {
      scopes: WORKSPACE_AND_APP,
      actions: {
        up: "前の手",
        down: "次の手",
        "[ContextMenu]": "いまの手の行の操作を開く",
        "shift+f10": "いまの手の行の操作を開く",
      },
    },
  },
  {
    place: "ツリーの行",
    action: "行の操作を開く",
    keys: ["[ContextMenu]", "shift+f10"],
  },
  {
    place: "ドックのタブ列",
    action: "タブを移す（端で回る）",
    keys: ["left", "right"],
    informs: { scopes: WORKSPACE_AND_APP, actions: { left: "タブを移す", right: "タブを移す" } },
  },
  {
    place: "サイドバーの境界",
    action: "サイドバーの幅を変える",
    keys: ["left", "right"],
    informs: {
      scopes: WORKSPACE_AND_APP,
      actions: { left: "サイドバーの幅を変える", right: "サイドバーの幅を変える" },
    },
  },
  {
    place: "ドックの境界",
    action: "ドックの高さを変える",
    keys: ["up", "down"],
    informs: {
      scopes: WORKSPACE_AND_APP,
      actions: { up: "ドックの高さを変える", down: "ドックの高さを変える" },
    },
  },
  { place: "棋譜を作成のタブ", action: "タブを移す（端で回る）", keys: ["left", "right"] },
  {
    place: "課題局面の一覧の状態のタブ",
    action: "タブを移す（端で回る）",
    keys: ["left", "right"],
    informs: { scopes: ["studyPositions"], actions: { left: "タブを移す", right: "タブを移す" } },
  },
  {
    place: "対局を始めるの開始局面",
    action: "隣を選ぶ（端で回る）",
    keys: ["left", "right", "up", "down"],
  },
  {
    place: "局面の保存の研究状態",
    action: "隣を選ぶ（端で回る）",
    keys: ["left", "right", "up", "down"],
    informs: {
      scopes: ["studyPositionSave"],
      actions: { left: "隣を選ぶ", right: "隣を選ぶ", up: "隣を選ぶ", down: "隣を選ぶ" },
    },
  },
  {
    place: "設定のプリセットの表",
    action: "行を移る、適用する",
    keys: ["up", "down", "home", "end", "enter", "space"],
    informs: {
      scopes: APP,
      actions: {
        up: "行を移る",
        down: "行を移る",
        home: "行を移る",
        end: "行を移る",
        enter: "適用する",
        space: "適用する",
      },
    },
  },
  {
    place: "行の操作・手の操作のメニュー",
    action: "項目を移る（↑↓ は端で回る）、閉じて開いた行か一覧へ戻る",
    keys: ["up", "down", "home", "end", "tab"],
  },
  { place: "ツリーの名前の欄", action: "確定、取り消す", keys: ["enter", "escape"] },
  {
    place: "タグの欄",
    action: "タグを追加する、空のとき最後のタグを削除する、入力中の文字を削除する",
    keys: ["enter", "backspace", "escape"],
  },
  { place: "設定の評価関数と定跡のフォルダの名前の欄", action: "作成する", keys: ["enter"] },
  { place: "押すもの（ボタン、チェック、タブ）", action: "押す", keys: ["enter", "space"] },
  {
    place: "文字の欄",
    action: "文字を入力する、カーソルを動かす、選ぶ",
    keys: null,
    keysText: "文字と編集のキー",
  },
];

/** 固定のキーを読む。どれも1打で、修飾キーは表に書いたものだけ（OS で変わらない） */
export function fixedStroke(text: string): KeyStroke {
  const sequence = parseKeySequence(text, "macos");
  if (sequence?.kind !== "strokes") throw new Error(`固定のキー「${text}」を読めない`);
  return sequence.strokes[0];
}

/** その受ける場所の操作に記録したとき「知らせる」固定のキー。当たらなければ `null` */
export function informingFixedKey(
  stroke: KeyStroke,
  scope: KeybindingScope,
): { place: string; action: string } | null {
  const id = keyStrokeId(stroke);
  for (const row of FIXED_KEY_ROWS) {
    if (!row.informs?.scopes.includes(scope)) continue;
    const hit = Object.entries(row.informs.actions).find(
      ([text]) => keyStrokeId(fixedStroke(text)) === id,
    );
    if (hit) return { place: row.place, action: hit[1] };
  }
  return null;
}
