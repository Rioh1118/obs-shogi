import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";
import type { CursorPath } from "@/entities/kifu/model/cursor";
import { resolveLine } from "@/entities/kifu/lib/resolveLine";

function sameCommentLines(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function normalizeCommentLines(comments: string[]): string[] {
  return comments.flatMap((line) =>
    String(line ?? "")
      .replace(/\r\n?/g, "\n")
      .split("\n"),
  );
}

export function linesToEditorText(lines: string[]): string {
  return lines.join("\n");
}

/**
 * 入力欄の文を、JKF の `comments` の配列に変換する。配列の1つの要素が、文の1行である。末尾の空の
 * 行は除く。
 *
 * KIF、KI2、CSA は末尾の空の行を保持しないで、JKF は保持する。除かない場合は、開き直した後の行の
 * 数が、形式によって異なる。
 */
export function editorTextToLines(text: string): string[] {
  const lines = String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n");

  while (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }

  return lines;
}

function getMoveByCursor(jkf: JKFData, cursor: CursorPath | null): JKFMove | null {
  if (!cursor) return null;

  try {
    const { line, startTe } = resolveLine(jkf, cursor.forkPointers, cursor.tesuu + 1);
    return line[cursor.tesuu - startTe] ?? null;
  } catch {
    return null;
  }
}

/**
 * `cursor` の位置の指し手のコメントを、1行を1つの要素にして返す。コメントがない場合と、`cursor` の
 * 位置の手がない場合は、どちらも空の配列を返す
 */
export function getCommentsByCursor(jkf: JKFData, cursor: CursorPath | null): string[] {
  const move = getMoveByCursor(jkf, cursor);
  if (!move?.comments) return [];
  return normalizeCommentLines(move.comments);
}

/**
 * `cursor` の位置に、指し手のコメントを設定する。`jkf` を直接変更するので、`cloneJkf` で複製した
 * 棋譜を渡す。`comments` が空の場合は、コメントを削除する。
 *
 * - `ok`: 偽の場合は、`cursor` の位置の手がないので、コメントを設定していない
 * - `changed`: 偽の場合は、`jkf` を変更していない
 */
export function setCommentsByCursorInKifu(
  jkf: JKFData,
  cursor: CursorPath,
  comments: string[],
): { ok: boolean; changed: boolean } {
  const move = getMoveByCursor(jkf, cursor);
  if (!move) return { ok: false, changed: false };

  const nextComments = normalizeCommentLines(comments);
  const prevComments = normalizeCommentLines(move.comments ?? []);

  if (sameCommentLines(prevComments, nextComments)) {
    return { ok: true, changed: false };
  }

  if (nextComments.length === 0) {
    delete move.comments;
  } else {
    move.comments = nextComments;
  }

  return { ok: true, changed: true };
}
