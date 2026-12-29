import { useState } from "react";
import { isResolvedByConflictDialog, type FsError } from "@/entities/file-tree/api/error";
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

type WriteKifu = (
  dir: string,
  file: { fileName: string; format: KifuFormat },
) => AsyncResult<string, FsError>;

/**
 * 新しい棋譜のファイルの名前、形式、保存先と、作成する関数を返す。
 *
 * `create` は、名前か保存先がない場合と、作成を実行している間は、何も実行しない。
 * 同じ名前の項目がある失敗は、`FileConflictDialog` が表示するので、`error` に設定しない。
 */
export function useNewKifuFile({ memory, initialDir, onCreated, onCreatingChange }: Options) {
  const [name, setName] = useState("");
  const [format, setFormat] = useState<KifuFormat>("kif");
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<FsError | null>(null);
  const saveDir = useSaveDir(memory, initialDir);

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
      } else if (!isResolvedByConflictDialog(result.error.code)) {
        setError(result.error);
      }
    } finally {
      setIsCreating(false);
      onCreatingChange?.(false);
    }
  };

  return {
    name,
    setName,
    format,
    setFormat,
    saveDir,
    /** 名前と保存先が、どちらも書き込める値であるかどうか */
    isNamed: fileName !== "" && targetDir !== null,
    isCreating,
    error,
    clearError: () => setError(null),
    create,
  };
}

export type NewKifuFile = ReturnType<typeof useNewKifuFile>;
