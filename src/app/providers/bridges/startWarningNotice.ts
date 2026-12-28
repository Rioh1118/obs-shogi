import type { StartWarning } from "@/entities/engine";

type WarningTexts = {
  [K in StartWarning["kind"]]: ((warning: Extract<StartWarning, { kind: K }>) => string) | null;
};

function bookNameExample(file: string): string {
  return /\.ybb$/i.test(file) ? "user_book1.ybb" : "user_book1.db";
}

const TEXTS: WarningTexts = {
  notDeclared: null,
  overriddenByBinding: ({ name }) =>
    `${name} は評価関数・定跡の選択か検討の決まりの値で送りました（プリセットの値は使っていません）。`,
  clamped: ({ name, value }) =>
    `${name} はエンジンの範囲に収まらないので ${value} で送りました。プリセットの値を範囲に収めてください。`,
  notInVars: ({ name, value }) =>
    `${name} の「${value}」はエンジンの選択肢に無いので送っていません。プリセットの値を直してください。`,
  invalidType: ({ name, value }) =>
    `${name} の「${value}」はエンジンが受けない形なので送っていません。プリセットの値を直してください。`,
  evalNotSupported: () =>
    "このエンジンは評価関数を指定できないので、選んだ評価関数を送っていません。",
  evalNotChosen: ({ name }) =>
    `このエンジンは評価関数を受けます（${name}）が、プリセットで選んでいないのでエンジンの初期値で動いています。「設定」の「エンジン管理」タブで評価関数を選択してください。`,
  evalNeedsFile: ({ name }) =>
    `このエンジンは評価関数をファイルで受けます（${name}）。フォルダを選んでいるので送っていません。ファイルを選択してください。`,
  bookNotSupported: () => "このエンジンは定跡を指定できないので、定跡なしで検討しています。",
  bookNameNotInVars: ({ file }) =>
    `このエンジンは決まった名前の定跡しか読めないので、${file} は使わず定跡なしで検討しています。エンジンが受ける名前（${bookNameExample(file)} など）に変えて選択し直してください。`,
  bookCannotBeDisabled: () =>
    "このエンジンは定跡を切れないので、エンジンの初期値の定跡を使うことがあります。",
  bookPathCheckTimedOut: ({ file }) =>
    `${file} をエンジンが受けられるかを確認しましたが、上限の時間内に答えがなかったので定跡なしで検討しています。もう一度起動するか、エンジンが受ける名前（${bookNameExample(file)} など）に変えて選択し直してください。`,
  bookNotLoaded: ({ file }) =>
    /\.ybb$/i.test(file)
      ? `エンジンが定跡 ${file} を読み込めなかったので、定跡なしで検討しています。${file} が book フォルダに在るかを確認してください。在る場合は、.ybb を読み込めない版のエンジン（やねうら王 V9.00 など）です。同じ名前の .db を book フォルダに置いて、その .db を選択してください。`
      : `エンジンが定跡 ${file} を読めなかったので、定跡なしで検討しています。ファイルが在るか・形式が合っているかを確認して選択し直してください。`,
  bookLoadUnconfirmed: ({ file }) =>
    /\.ybb$/i.test(file)
      ? `定跡 ${file} を読んだことをエンジンが知らせてこなかったので、使われていないかもしれません。同じ名前の .db が book フォルダにあると、エンジンはそちらを読みます。`
      : `定跡 ${file} を読んだことをエンジンが知らせてこなかったので、使われていないかもしれません。エンジンが受ける名前（${bookNameExample(file)} など）に変えて選択し直すと確実です。`,
};

function textOf(warning: StartWarning): string | null {
  if (!Object.prototype.hasOwnProperty.call(TEXTS, warning.kind)) {
    return "保存した設定の一部を送っていません。";
  }
  const text = TEXTS[warning.kind] as ((w: StartWarning) => string) | null;
  return text ? text(warning) : null;
}

export function startWarningBody(warnings: StartWarning[], shown = 3): string | null {
  const texts = warnings.map(textOf).filter((t): t is string => t !== null);
  if (texts.length === 0) return null;
  const lines = texts.slice(0, shown);
  const rest = texts.length - lines.length;
  return rest > 0 ? `${lines.join("\n")}\nほか ${rest} 件。` : lines.join("\n");
}
