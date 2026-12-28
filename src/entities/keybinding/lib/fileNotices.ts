import type { KeybindingsShapeProblem } from "@/entities/keybinding/api/keybindingsFile";
import type { KeybindingsFileState } from "@/entities/keybinding/lib/resolveKeybindings";

/**
 * 割り当てのファイルの状態の通知。`inBand` は、通知のバーにも表示するかどうかを示す。`action` は
 * 通知に表示するボタンで、`openLocation` は「ファイルの場所を開く」、`removeRetired` は
 * 「ファイルから削除」である
 */
export type KeybindingsFileNotice = {
  tier: "info" | "warning" | "danger";
  inBand: boolean;
  action: "openLocation" | "removeRetired" | null;
  title: string;
  body: string;
};

const SHAPE_PROBLEMS: Record<KeybindingsShapeProblem, string> = {
  notAnObject: "最上位の値がオブジェクトではありません",
  keybindingsNotAnArray: "keybindings が配列ではありません",
  versionNotAPositiveInteger: "version が1以上の整数ではありません",
};

const RUNS_ON_DEFAULTS_UNTIL_FIXED = "ファイルを直すまで、初期値の割り当てで動きます。";

/** ファイルの状態の通知を、表示する順に返す。問題がない場合は空の配列を返す */
export function keybindingsFileNotices(file: KeybindingsFileState): KeybindingsFileNotice[] {
  switch (file.stage) {
    case "missing":
      return [];
    case "unreadable":
      return [
        {
          tier: "danger",
          inBand: true,
          action: "openLocation",
          title: "キーの割り当てのファイルを読めず、初期値の割り当てで動いています",
          body: "ファイルの権限を確認してください。",
        },
      ];
    case "invalidJson":
      return [
        {
          tier: "danger",
          inBand: true,
          action: "openLocation",
          title: `キーの割り当てのファイルの ${file.line}行目 ${file.column}文字目が読めません`,
          body: RUNS_ON_DEFAULTS_UNTIL_FIXED,
        },
      ];
    case "wrongShape":
      return [
        {
          tier: "danger",
          inBand: true,
          action: "openLocation",
          title: `キーの割り当てのファイルの形が違います（${SHAPE_PROBLEMS[file.problem]}）`,
          body: RUNS_ON_DEFAULTS_UNTIL_FIXED,
        },
      ];
    case "read":
      return readNotices(file);
  }
}

function readNotices(
  file: Extract<KeybindingsFileState, { stage: "read" }>,
): KeybindingsFileNotice[] {
  if (file.newerVersion) {
    return [
      {
        tier: "warning",
        inBand: false,
        action: null,
        title: "新しい版の ObsShogi が書いたファイルなので、この版では変更できません",
        body: "アプリを更新すると変更できます。",
      },
    ];
  }
  const notices: KeybindingsFileNotice[] = [];
  const [first] = file.unused;
  if (first) {
    notices.push({
      tier: "danger",
      inBand: true,
      action: "openLocation",
      title: `キーの割り当てのうち ${file.unused.length}件を使っていません（${first.entry}件目: ${first.reason}）`,
      body: "ファイルのその件を直してください。",
    });
  }
  if (file.retiredCommands > 0) {
    notices.push({
      tier: "info",
      inBand: true,
      action: "removeRetired",
      title: `この版で無くなった操作の割り当てが ${file.retiredCommands}件、ファイルに残っています`,
      body: "使われないので、ファイルから削除できます。",
    });
  }
  if (file.unknownCommands > 0) {
    notices.push({
      tier: "info",
      inBand: false,
      action: null,
      title: `この版の ObsShogi が知らない操作の割り当てが ${file.unknownCommands}件あります`,
      body: "ファイルには残し、使いません。",
    });
  }
  return notices;
}

/**
 * 設定のタブから割り当てを変更できる状態の場合に真を返す。一部の項目を使用していない場合も、
 * 変更できる
 */
export function canEditKeybindings(file: KeybindingsFileState): boolean {
  return file.stage === "missing" || (file.stage === "read" && !file.newerVersion);
}
