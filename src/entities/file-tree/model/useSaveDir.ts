import { useCallback, useMemo, useState } from "react";
import {
  readRecentSaveDirs,
  readRememberedSaveDir,
  rememberSaveDir,
  useAppConfig,
} from "@/entities/app-config";
import type { FolderChoice } from "@/shared/ui/Form/folderRows";
import type { FolderPickOutcome } from "@/shared/ui/Form/useFolderPick";
import { FOLDER_GONE_MESSAGE, NO_WORKSPACE_MESSAGE } from "@/shared/ui/Form/folderFieldText";
import { separatorOf } from "@/entities/file-tree/lib/path";
import { absoluteDir, relativeDirs } from "@/entities/file-tree/lib/relativeDir";
import { useFileTree } from "@/entities/file-tree/model/useFileTree";
import { usePickFolder } from "@/entities/file-tree/model/usePickFolder";

type SaveDir = {
  /** ファイルツリーの全部のフォルダ */
  folders: FolderChoice[];
  separator: "/" | "\\";
  /** 選択しているフォルダの相対パス。ファイルツリーの読み込みが完了するまで `null` */
  dir: string | null;
  setDir: (dir: string) => void;
  /** 書き込むフォルダの絶対パス。書き込めない場合は `null` */
  targetDir: string | null;
  /** 書き込めない理由の文。問題がない場合は `null` */
  problem: string | null;
  loading: boolean;
  /** 最近使った場所。新しい順である。ファイルツリーにない場所を含む */
  recent: readonly string[];
  /**
   * 現在の値を、前回作成した場所と最近使った場所に保存する。棋譜の作成に成功した後に呼び出す。
   * 保存に失敗した場合も reject しない
   */
  remember: () => Promise<void>;
  pick: (dir: string) => Promise<FolderPickOutcome>;
};

export type SaveDirMemory = "create_file" | "study_position";

const MEMORY_FIELD = {
  create_file: "save_dir_create_file",
  study_position: "save_dir_study_position",
} as const satisfies Record<SaveDirMemory, string>;

/**
 * 保存先のフォルダの入力欄の値と操作を返す。`memory` は、前回作成した場所を保存する設定の
 * 種類である。`initialDir` は、最初に選択するフォルダの絶対パスである。
 *
 * 最初の値は、`initialDir`、前回作成した場所、ワークスペースのフォルダの順序で、
 * ファイルツリーにある最初の値になる。値を決定するのは、ファイルツリーの読み込みが完了した時点と、
 * ワークスペースが変わった時点だけである。
 */
export function useSaveDir(memory: SaveDirMemory, initialDir?: string): SaveDir {
  const { fileTree, isLoading } = useFileTree();
  const { config, setSaveDirConfig } = useAppConfig();
  const field = MEMORY_FIELD[memory];
  const remembered = readRememberedSaveDir(config?.[field]);
  const pick = usePickFolder("保存先");

  const rootPath = fileTree?.path ?? "";
  const dirs = useMemo(() => (fileTree ? relativeDirs(fileTree) : []), [fileTree]);
  const [dir, setDir] = useState<string | null>(null);
  const [decidedFor, setDecidedFor] = useState<string | null>(null);

  if (fileTree && decidedFor !== rootPath) {
    setDecidedFor(rootPath);
    const fromTree = initialDir
      ? dirs.find((candidate) => absoluteDir(rootPath, candidate) === initialDir)
      : undefined;
    const fromMemory = remembered !== null && dirs.includes(remembered) ? remembered : undefined;
    setDir(fromTree ?? fromMemory ?? "");
  }

  const gone = fileTree !== null && dir !== null && !dirs.includes(dir);
  const problem =
    fileTree === null
      ? isLoading
        ? null
        : NO_WORKSPACE_MESSAGE
      : gone
        ? FOLDER_GONE_MESSAGE
        : null;

  const savedRecent = config?.save_dir_recent;
  const recent = useMemo(() => readRecentSaveDirs(savedRecent), [savedRecent]);

  const remember = useCallback(async () => {
    if (dir === null) return;
    const patch = { [field]: dir, save_dir_recent: rememberSaveDir(savedRecent, dir) };
    await setSaveDirConfig(patch); // async-result-ignored: 保存に失敗しても、棋譜の作成は完了している
  }, [dir, field, savedRecent, setSaveDirConfig]);

  return {
    folders: useMemo(() => dirs.map((value) => ({ value })), [dirs]),
    separator: separatorOf(rootPath),
    dir,
    setDir,
    targetDir: fileTree && dir !== null && !gone ? absoluteDir(rootPath, dir) : null,
    problem,
    loading: fileTree === null && isLoading,
    recent,
    remember,
    pick,
  };
}
