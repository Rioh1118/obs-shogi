import { isNameInputError, type FsError } from "@/entities/file-tree/api/error";
import { validateBasename } from "@/entities/file-tree/lib/validateBasename";
import type { AsyncResult } from "@/shared/lib/result";

/**
 * 名前の決定の結果。`shown` は、名前の入力欄に表示する失敗である。`ok` が偽で `shown` がない
 * 場合は、別の場所が失敗を表示する
 */
export type CommitOutcome = { ok: true } | { ok: false; shown?: FsError };

/**
 * 名前を検査して、使用できる場合に `run` を実行する。成功した場合は `onCommitted` を呼び出す。
 * `run` には、前後の空白を削除した名前を渡す。
 *
 * TODO(#282): モーダルのファイル名の入力欄は、この関数を使用していない
 */
export async function commitName(
  raw: string,
  run: (name: string) => AsyncResult<void, FsError>,
  onCommitted: () => void,
): Promise<CommitOutcome> {
  const validated = validateBasename(raw);
  if (!validated.success) return { ok: false, shown: validated.error };

  const res = await run(validated.data);
  if (res.success) {
    onCommitted();
    return { ok: true };
  }

  return { ok: false, shown: isNameInputError(res.error.code) ? res.error : undefined };
}
