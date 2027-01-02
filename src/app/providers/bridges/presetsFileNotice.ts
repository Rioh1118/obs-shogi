import type { PresetsLoadNotice, SaveFailure } from "@/entities/engine-presets";
import type { NotifyTier } from "@/shared/lib/notification/types";
import { getBaseName } from "@/shared/lib/path";

export type PresetsNoticeAction = "reload" | "settings" | "saveSelection";

export type PresetsFileNoticeView =
  | { presentation: "toast"; tier: Exclude<NotifyTier, "silent">; title: string; body: string }
  | {
      presentation: "banner";
      tier: Exclude<NotifyTier, "silent">;
      title: string;
      body: string;
      action: PresetsNoticeAction;
    };

const OPENED_READ_ONLY = "変更できない状態で開いています。";
const CHECK_FOLDER =
  "設定のフォルダに書き込めるかを確認して、「もう一度読み込む」を押してください。";

type LoadNoticeBuilders = {
  [K in PresetsLoadNotice["kind"]]: (
    notice: Extract<PresetsLoadNotice, { kind: K }>,
  ) => PresetsFileNoticeView;
};

const LOAD_NOTICE_BUILDERS: LoadNoticeBuilders = {
  migrated: ({ backup }) => ({
    presentation: "toast",
    tier: "info",
    title: "プリセットの保存形式を更新しました",
    body: `元のファイルは ${getBaseName(backup)} として残してあります。`,
  }),
  backupFailed: () => ({
    presentation: "banner",
    tier: "danger",
    title: "プリセットを新しい形式に移せませんでした",
    body: "元のファイルを残せなかったため、" + OPENED_READ_ONLY + CHECK_FOLDER,
    action: "reload",
  }),
  migrationFailed: () => ({
    presentation: "banner",
    tier: "danger",
    title: "プリセットを新しい形式に移せませんでした",
    body: "新しい形式で書き戻せなかったため、" + OPENED_READ_ONLY + CHECK_FOLDER,
    action: "reload",
  }),
  recovered: ({ destination }) => ({
    presentation: "banner",
    tier: "warning",
    title: "プリセットのファイルを読めませんでした",
    body:
      `読めなかったファイルは ${getBaseName(destination)} として同じフォルダに残し、` +
      "初期値のプリセットから始めています。",
    action: "settings",
  }),
  notRecovered: () => ({
    presentation: "banner",
    tier: "danger",
    title: "プリセットのファイルを読めませんでした",
    body: "読めなかったファイルを移せなかったため、" + OPENED_READ_ONLY + CHECK_FOLDER,
    action: "reload",
  }),
  newerVersion: () => ({
    presentation: "banner",
    tier: "warning",
    title: "新しい版のアプリで保存されたプリセットです",
    body: "この版では変更できません。アプリを更新すると変更できるようになります。",
    action: "settings",
  }),
  unreadable: () => ({
    presentation: "banner",
    tier: "danger",
    title: "プリセットのファイルを読めませんでした",
    body:
      "ファイルを開けなかったため、" +
      OPENED_READ_ONLY +
      "ファイルの権限を確認して、「もう一度読み込む」を押してください。",
    action: "reload",
  }),
};

const UNKNOWN_LOAD_NOTICE: PresetsFileNoticeView = {
  presentation: "banner",
  tier: "warning",
  title: "プリセットのファイルで問題が起きました",
  body: "「もう一度読み込む」を押して、状態を確認してください。",
  action: "reload",
};

/** 読み込みで起きたことの通知を返す。Rust が追加した、このアプリが知らない種類の場合は、読み込み直しを勧める通知を返す。 */
export function presetsLoadNoticeView(notice: PresetsLoadNotice): PresetsFileNoticeView {
  const build = LOAD_NOTICE_BUILDERS[notice.kind] as
    ((notice: PresetsLoadNotice) => PresetsFileNoticeView) | undefined;
  return build ? build(notice) : UNKNOWN_LOAD_NOTICE;
}

export const PRESETS_SAVE_NOTICES: Record<SaveFailure["kind"], PresetsFileNoticeView> = {
  conflict: {
    presentation: "banner",
    tier: "warning",
    title: "プリセットが別の場所で変更されました",
    body:
      "変更は保存していません。「もう一度読み込む」で最新の内容を読み込んでから、もう一度操作してください。" +
      "編集中の入力がある場合は、そのプリセットが削除されていなければ、読み込んだ後も残ります。" +
      "保存すると、そのプリセットの、別の場所での変更を上書きします。",
    action: "reload",
  },
  readOnly: {
    presentation: "banner",
    tier: "danger",
    title: "プリセットを保存できません",
    body: "変更は保存していません。プリセットのファイルを変更できない状態です。「もう一度読み込む」で状態を確認してください。",
    action: "reload",
  },
  io: {
    presentation: "banner",
    tier: "warning",
    title: "プリセットを保存できませんでした",
    body: "変更は保存していません。設定のフォルダに書き込めるかを確認して、もう一度保存してください。",
    action: "settings",
  },
  invalid: {
    presentation: "banner",
    tier: "danger",
    title: "プリセットを保存できませんでした",
    body: "変更は保存していません。保存できない値が含まれています。プリセットを見直してください。",
    action: "settings",
  },
  unknown: {
    presentation: "banner",
    tier: "warning",
    title: "プリセットを保存できませんでした",
    body: "変更は保存していません。もう一度保存してください。",
    action: "settings",
  },
};

export const PRESETS_LOAD_FAILED: PresetsFileNoticeView = {
  presentation: "banner",
  tier: "danger",
  title: "プリセットを読み込めませんでした",
  body: "検討に使うプリセットが読めていません。「もう一度読み込む」を押してください。",
  action: "reload",
};

/** 選択したプリセットを設定に保存できなかった場合の通知を返す。 */
export function presetSelectionNotSavedNotice(reason: string): PresetsFileNoticeView {
  return {
    presentation: "banner",
    tier: "warning",
    title: "使うプリセットを保存できませんでした",
    body:
      "現在の選択は、アプリを閉じるまで有効です。" +
      `設定のフォルダに書き込めるかを確認して、「もう一度保存」を押してください。（${reason}）`,
    action: "saveSelection",
  };
}

/** 読み取れなかったプリセットがある場合の通知を返す。ない場合は `null` を返す。 */
export function presetsUnreadableNotice(count: number) {
  if (count === 0) return null;
  return {
    tier: "warning",
    presentation: "toast",
    title: `読めなかったプリセットが ${count} 件あります`,
    body: "ファイルには残してあります。",
  } as const;
}
