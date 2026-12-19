import type { KeybindingsShapeProblem } from "@/entities/keybinding/api/keybindingsFile";
import type { KeybindingsFileState } from "@/entities/keybinding/lib/resolveKeybindings";

/**
 * キーの割り当てのファイルの状態を、利用者への知らせにする。文と tier の正本は
 * `docs/spec/features/keybindings.md` の「失敗の見せ方」の表。上の帯に出すかも表が決める。
 *
 * 知らせは2か所に出る。上の帯（`KeybindingsFileBridge`）と、設定の「キーの割り当て」タブの中（第4の刻み）。
 * 文は仕様の1文を、題（最初の文。句点を除く）と本文（残り）に分けて持つ
 */
export type KeybindingsFileNotice = {
  tier: "info" | "warning" | "danger";
  /** 起動と読み直しで、新しくこの状態になったときに上の帯に出すか */
  inBand: boolean;
  /**
   * 知らせに付ける押すもの。上の帯とタブで同じものを付ける。
   * `openLocation` は「ファイルの場所を開く」、`removeRetired` は「ファイルから削除」
   */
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

/**
 * その状態で出す知らせを、表の順に並べる。読めなかったとき（読めない・JSON として読めない・形が違う）は1つ、
 * 読めたときは0〜3つ（一部の件が読めない、消した操作の件がある、知らない操作の件がある。新しい版はほかの3つを付けない）
 */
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
    // 2件以上でも、最初の件の理由だけを出す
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
 * タブから変えてよい状態か。読めない・JSON として読めない・形が違う・新しい版の間は変えられない
 * （仕様の「失敗の見せ方」の編集を止める状態）。一部の件が読めない、知らない操作の件があるだけなら変えられる
 */
export function canEditKeybindings(file: KeybindingsFileState): boolean {
  return file.stage === "missing" || (file.stage === "read" && !file.newerVersion);
}
