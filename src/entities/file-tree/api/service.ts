import { invoke } from "@tauri-apps/api/core";

import { toFileTreeNode } from "@/entities/file-tree/api/adapter";
import { asFsError, type FsError } from "@/entities/file-tree/api/error";
import type { FileTreeNode } from "@/entities/file-tree/model/types";
import { detectAndParseKifu } from "@/entities/kifu/api/parse";
import { createInitialJKFData } from "@/entities/kifu/lib/createInitialJKFData";
import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuCreationOptions } from "@/entities/kifu/model/kifu";
import type { FileTreeNode as RustFileTreeNode, WatchStatus } from "@/shared/api/wire.gen";
import { trackFileWrite } from "@/shared/lib/pendingWork";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";

async function attempt<T>(run: () => Promise<T>): AsyncResult<T, FsError> {
  try {
    return Ok(await run());
  } catch (e) {
    return Err(asFsError(e));
  }
}

export function fetchTree(rootDir: string): AsyncResult<FileTreeNode, FsError> {
  return attempt(async () =>
    toFileTreeNode(await invoke<RustFileTreeNode>("get_file_tree", { rootDir })),
  );
}

/** ワークスペースの監視の状態を返す。取得に失敗した場合は `pending` を返す */
export async function watchStatus(rootDir: string): Promise<WatchStatus> {
  try {
    return await invoke<WatchStatus>("workspace_watch_status", { rootDir });
  } catch {
    return "pending";
  }
}

/** ファイルをテキストとして読み取る。失敗した場合も reject しないで `Err` を返す */
export function readText(filePath: string): AsyncResult<string, FsError> {
  return attempt(() => invoke<string>("read_file", { filePath }));
}

/** 棋譜のファイルをテキストとして読み取る。`Err` には必ず `path` がある */
export async function readKifu(node: FileTreeNode): AsyncResult<string, FsError> {
  const read = await readText(node.path);
  if (read.success) return read;

  const { error } = read;
  return Err(error.path ? error : { ...error, path: node.path });
}

export function createKifu(
  parentDir: string,
  opt: KifuCreationOptions,
): AsyncResult<string, FsError> {
  return attempt(() => createKifuFile(parentDir, opt.fileName, createInitialJKFData(opt)));
}

export function createKifuFromJkf(
  parentDir: string,
  fileName: string,
  jkf: JKFData,
): AsyncResult<string, FsError> {
  return attempt(() => createKifuFile(parentDir, fileName, jkf));
}

function createKifuFile(parentDir: string, fileName: string, jkfData: JKFData): Promise<string> {
  return trackFileWrite(invoke<string>("create_kifu_file", { parentDir, fileName, jkfData }));
}

export function importKifu(
  parentDir: string,
  fileName: string,
  raw: string,
): AsyncResult<string, FsError> {
  return attempt(async () => {
    const { jkf } = detectAndParseKifu(raw);
    return await trackFileWrite(
      invoke<string>("import_kifu_file", { parentDir, fileName, jkfData: jkf }),
    );
  });
}

export function createDir(parentDir: string, dirName: string): AsyncResult<string, FsError> {
  return attempt(() => trackFileWrite(invoke<string>("create_directory", { parentDir, dirName })));
}

export function removeFile(filePath: string): AsyncResult<void, FsError> {
  return attempt(async () => {
    await trackFileWrite(invoke("delete_file", { filePath }));
  });
}

export function removeDir(dirPath: string): AsyncResult<void, FsError> {
  return attempt(async () => {
    await trackFileWrite(invoke("delete_directory", { dirPath }));
  });
}

export function renameFile(filePath: string, newFileName: string): AsyncResult<string, FsError> {
  return attempt(() =>
    trackFileWrite(invoke<string>("rename_kifu_file", { filePath, newFileName })),
  );
}

export function moveFile(
  filePath: string,
  destDir: string,
  newFileName?: string,
): AsyncResult<string, FsError> {
  return attempt(() =>
    trackFileWrite(invoke<string>("mv_kifu_file", { filePath, destDir, newFileName })),
  );
}

export function renameDir(dirPath: string, newDirName: string): AsyncResult<string, FsError> {
  return attempt(() => trackFileWrite(invoke<string>("rename_directory", { dirPath, newDirName })));
}

export function moveDir(
  dirPath: string,
  destParentDir: string,
  newDirName?: string,
): AsyncResult<string, FsError> {
  return attempt(() =>
    trackFileWrite(invoke<string>("mv_directory", { dirPath, destParentDir, newDirName })),
  );
}
