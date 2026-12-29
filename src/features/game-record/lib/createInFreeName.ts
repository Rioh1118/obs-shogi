import { describeFsError, type CreatedRecordFile, type useFileTree } from "@/entities/file-tree";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { MAX_COPIES, recordFileName } from "@/features/game-record/lib/recordFileName";
import type { Recording } from "@/features/game-record/lib/recording";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";

type CreateRecordFile = ReturnType<typeof useFileTree>["createRecordFile"];

/** 記録先のファイルを作成する。同じ名前のファイルがある場合は、番号を追加した名前で、もう一度作成する。 */
export async function createInFreeName(
  createRecordFile: CreateRecordFile,
  { target, settings }: Pick<Recording, "target" | "settings">,
  jkf: JKFData,
  pressedAt: Date,
): AsyncResult<CreatedRecordFile, string> {
  const { black, white } = settings;
  for (let copy = 1; copy <= MAX_COPIES; copy += 1) {
    const name = recordFileName(pressedAt, black, white, target.format, copy);
    const created = await createRecordFile(target.folder, name, jkf);
    if (created.success) return Ok(created.data);
    if (created.error.code !== "already_exists") return Err(describeFsError(created.error.code));
  }
  return Err(describeFsError("already_exists"));
}
