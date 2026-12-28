export const FOLDER_GONE_MESSAGE = "このフォルダはありません。ほかのフォルダを選択してください";

export const NO_WORKSPACE_MESSAGE = "保存先がありません。先にワークスペースを開いてください";

export const HIDDEN_FOLDER_MESSAGE =
  "このフォルダはツリーに出ないため選べません。ほかのフォルダを選択してください";

/** @param rootName ワークスペースのフォルダの名前。名前がないルート（`C:\`）では、パス */
export function outsideWorkspaceMessage(picked: string, rootName: string): string {
  return `${picked}はワークスペース（${rootName}）の外です。${rootName}の中のフォルダを選択してください`;
}

export function pickFailedMessage(label: string, reason: string): string {
  return `${label}を選択できませんでした。もう一度選択してください（${reason}）`;
}
