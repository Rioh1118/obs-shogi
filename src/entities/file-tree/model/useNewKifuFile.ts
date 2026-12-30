import { useState } from "react";
import {
  describeFsError,
  isNameInputError,
  isResolvedByConflictDialog,
  type FsError,
} from "@/entities/file-tree/api/error";
import { useSaveDir, type SaveDirMemory } from "@/entities/file-tree/model/useSaveDir";
import { kifuFileName, type KifuFormat } from "@/entities/kifu/model/kifu";
import type { AsyncResult } from "@/shared/lib/result";

type Options = {
  memory: SaveDirMemory;
  /** 最初に選択する保存先の絶対パス */
  initialDir?: string;
  onCreated: (absPath: string) => void;
  /** 作成を開始した時点と完了した時点で呼び出す */
  onCreatingChange?: (isCreating: boolean) => void;
};

function nameProblemOf(error: FsError | null): string | null {
  if (error === null) return null;
  if (isResolvedByConflictDialog(error.code)) {
    return "同じ名前の棋譜があります。別の名前を入力してください。";
  }
  return isNameInputError(error.code) ? describeFsError(error.code) : null;
}

type WriteKifu = (
  dir: string,
  file: { fileName: string; format: KifuFormat },
) => AsyncResult<string, FsError>;

/**
 * 新しい棋譜のファイルの名前、形式、保存先と、作成する関数を返す。
 *
 * `create` は、名前か保存先がない場合と、作成を実行している間は、何も実行しない。
 * 作成の失敗は、名前を修正すると成功する場合は `nameProblem` に、その他の場合は `failure` に
 * 設定する。名前、形式、保存先のどれかを変更すると、失敗を削除する。
 */
export function useNewKifuFile({ memory, initialDir, onCreated, onCreatingChange }: Options) {
  const [name, setName] = useState("");
  const [format, setFormat] = useState<KifuFormat>("kif");
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<FsError | null>(null);
  const saveDir = useSaveDir(memory, initialDir);

  const clearingError =
    <T>(set: (value: T) => void) =>
    (value: T) => {
      setError(null);
      set(value);
    };

  const { targetDir } = saveDir;
  const fileName = kifuFileName(name, format);

  const create = async (write: WriteKifu) => {
    if (!fileName || targetDir === null || isCreating) return;

    setError(null);
    setIsCreating(true);
    onCreatingChange?.(true);
    try {
      const result = await write(targetDir, { fileName, format });
      if (result.success) {
        void saveDir.remember();
        onCreated(result.data);
      } else {
        setError(result.error);
      }
    } finally {
      setIsCreating(false);
      onCreatingChange?.(false);
    }
  };

  const nameProblem = nameProblemOf(error);

  return {
    name,
    setName: clearingError(setName),
    format,
    setFormat: clearingError(setFormat),
    saveDir: { ...saveDir, setDir: clearingError(saveDir.setDir) },
    /** 名前と保存先が、どちらも書き込める値であるかどうか */
    isNamed: fileName !== "" && targetDir !== null,
    isCreating,
    /** 名前の入力欄の下に表示する失敗の文 */
    nameProblem,
    /** 名前を修正しても成功しない失敗 */
    failure: nameProblem === null ? error : null,
    create,
  };
}

export type NewKifuFile = ReturnType<typeof useNewKifuFile>;
