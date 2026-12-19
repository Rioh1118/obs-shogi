/** 選んでいたフォルダが消えたときの断り。4か所のフォルダの欄で同じ文（デザインシステムの `folder-field.md`） */
export const FOLDER_GONE_MESSAGE = "このフォルダはありません。ほかのフォルダを選択してください";

/** ワークスペースを開いていないときの断り */
export const NO_WORKSPACE_MESSAGE = "保存先がありません。先にワークスペースを開いてください";

/** 「選択…」で、ワークスペースの下にあるがツリーに出ないフォルダを選んだときの断り */
export const HIDDEN_FOLDER_MESSAGE =
  "このフォルダはツリーに出ないため選べません。ほかのフォルダを選択してください";

/**
 * 「選択…」でワークスペースの外を選んだときの断り。OS の画面は外を選べなくできないので、閉じた後に断る。
 *
 * @param rootName ワークスペースのフォルダ名。名前の無いルート（`C:\`）ではパスそのもの
 */
export function outsideWorkspaceMessage(picked: string, rootName: string): string {
  return `${picked}はワークスペース（${rootName}）の外です。${rootName}の中のフォルダを選択してください`;
}

/**
 * 「選択…」の後でツリーを読み直せなかったときの断り。設定のエンジンのフォルダの文と同じ形。
 *
 * @param label 欄のラベル（「保存先」「フォルダ」）
 */
export function pickFailedMessage(label: string, reason: string): string {
  return `${label}を選択できませんでした。もう一度選択してください（${reason}）`;
}
