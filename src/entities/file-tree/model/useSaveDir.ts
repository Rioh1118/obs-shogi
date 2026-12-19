import { useCallback, useMemo, useState } from "react";
import {
  readRecentSaveDirs,
  readRememberedSaveDir,
  rememberSaveDir,
  useAppConfig,
} from "@/entities/app-config";
import type { FolderChoice, FolderPickOutcome } from "@/shared/ui/Form/FolderField";
import { FOLDER_GONE_MESSAGE, NO_WORKSPACE_MESSAGE } from "@/shared/ui/Form/folderFieldText";
import { separatorOf } from "@/entities/file-tree/lib/path";
import { absoluteDir, relativeDirs } from "@/entities/file-tree/lib/relativeDir";
import { useFileTree } from "@/entities/file-tree/model/useFileTree";
import { usePickFolder } from "@/entities/file-tree/model/usePickFolder";

/** 保存先の欄に要るもの */
type SaveDir = {
  /** ツリーのフォルダ。ツリーが無ければ空 */
  folders: FolderChoice[];
  /** 見せる区切りの字。ワークスペースのパスに合わせる */
  separator: "/" | "\\";
  /** 選んでいるフォルダの、ワークスペースからの相対パス。まだ決めていなければ `null` */
  dir: string | null;
  setDir: (dir: string) => void;
  /** 書き手へ渡す絶対パス。書けないとき（ツリーが無い、値を決めていない、フォルダが消えた）は `null` */
  targetDir: string | null;
  /** 欄の下に出す、値の状態の断り */
  problem: string | null;
  /** ツリーを読み終えていない */
  loading: boolean;
  /** 最近使った場所（新しい順）。いまのツリーに無いものも含む。出す分を選ぶのは欄 */
  recent: readonly string[];
  /**
   * 作成に成功した時に呼ぶ。この欄の「前回作った場所」と最近使った場所を、いまの値で書く。
   * 書けなくても作成は済んでいるので、失敗は返さない（次に開いたときに前回の値が入らないだけ）
   */
  remember: () => Promise<void>;
  /** 「選択…」の流れ。欄の `onPick` へ渡す */
  pick: (dir: string) => Promise<FolderPickOutcome>;
};

/**
 * どの欄の記憶を使うか。棋譜を作成の作成タブとインポートタブは1つの記憶を共有する
 * （仕様 `create-file.md` の保存先、「開いたときの値」）
 */
type SaveDirMemory = "create_file" | "study_position";

const MEMORY_FIELD = {
  create_file: "save_dir_create_file",
  study_position: "save_dir_study_position",
} as const satisfies Record<SaveDirMemory, string>;

/**
 * 棋譜を作る画面の、保存先の欄の値を返す。
 *
 * **値を決めるのはツリーを読み終えた時の1回だけ。** ツリーから開いたなら押した行のフォルダ、
 * それがツリーに無いか来なければ前回この欄で作った場所、それも無ければワークスペース自身。決めた後に選んでいたフォルダが消えても、
 * ワークスペースへ戻さない。黙って戻すと、選んだ場所と違う所へ書く。値を残して断り、書けなくする。
 * ワークスペースが入れ替わったら別のワークスペースなので、同じ手順で決め直す。
 *
 * @param memory どの欄の記憶を読み書きするか
 * @param initialDir ツリーから開いたときのフォルダの絶対パス。ようこそ画面などからは来ない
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
    await setSaveDirConfig(patch); // async-result-ignored: 作成は済んでいて、失うのは次に開いた時の既定だけ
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
