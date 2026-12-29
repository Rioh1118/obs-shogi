/** キーの割り当てのファイルに書き込めなかった場合の、通知の見出しと本文 */
export const WRITE_FAILURE = {
  title: "ファイルに書けなかったので、キーは変わっていません",
  body: "ファイルの権限を確認してから、もう一度試してください。",
};

/** ダイアログの中に、1つの文章で表示する場合の文 */
export const WRITE_FAILURE_TEXT = `${WRITE_FAILURE.title}。${WRITE_FAILURE.body}`;
