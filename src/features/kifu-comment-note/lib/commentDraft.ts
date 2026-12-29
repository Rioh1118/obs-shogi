/** 編集しているコメントの本文と、保存の結果。 */
export type CommentDraft = {
  text: string;
  /** 保存済みの本文。`text` と異なる場合は、保存していない変更がある */
  savedText: string;
  /** 最後の保存が失敗した原因 */
  error: string | null;
};

export function newDraft(text: string): CommentDraft {
  return { text, savedText: text, error: null };
}

export function isUnsaved(draft: CommentDraft): boolean {
  return draft.text !== draft.savedText;
}

export function draftAfterSave(draft: CommentDraft, savedText: string): CommentDraft {
  return { ...draft, savedText, error: null };
}

/**
 * 保存が失敗した後の値を返す。
 *
 * @param savedText 保存を開始した時点の `savedText`。保存は、ファイルに書き込む前にメモリの棋譜を変更する。
 * 保存の間に付箋を開き直すと、書き込んでいない本文が `savedText` に入るので、元の値に戻す
 */
export function draftAfterFailure(
  draft: CommentDraft,
  error: string,
  savedText: string,
): CommentDraft {
  return { ...draft, savedText, error };
}
