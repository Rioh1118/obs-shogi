import { asFsError, type FsError } from "@/entities/file-tree/api/error";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import type { FileTreeNode } from "@/entities/file-tree/model/types";
import type { WatchStatus } from "@/entities/file-tree/api/rust-types";
import type { KifuCreationOptions } from "@/entities/kifu/model/kifu";
import * as fs from "@/entities/file-tree/api/fileSystem";
import { parseKifuStringToJKF } from "@/entities/kifu/api/parse";
import { createInitialJKFData } from "@/entities/kifu/lib/createInitialJKFData";
import type { JKFData } from "@/entities/kifu/model/jkf";

async function attempt<T>(run: () => Promise<T>): AsyncResult<T, FsError> {
  try {
    return Ok(await run());
  } catch (e) {
    return Err(asFsError(e));
  }
}

export function fetchTree(rootPath: string): AsyncResult<FileTreeNode, FsError> {
  return attempt(() => fs.getFileTree(rootPath));
}

/** ワークスペースの監視の状態を返す。取得に失敗した場合は `pending` を返す */
export async function watchStatus(rootPath: string): Promise<WatchStatus> {
  try {
    return await fs.workspaceWatchStatus(rootPath);
  } catch {
    return "pending";
  }
}

/** ファイルをテキストとして読み取る。失敗した場合も reject しないで `Err` を返す */
export function readText(path: string): AsyncResult<string, FsError> {
  return attempt(() => fs.readFile(path));
}

/** 棋譜のファイルをテキストとして読み取る。`Err` には必ず `path` がある */
export async function readKifu(node: FileTreeNode): AsyncResult<string, FsError> {
  const read = await readText(node.path);
  if (read.success) return read;

  const { error } = read;
  return Err(error.path ? error : { ...error, path: node.path });
}

export function createKifu(
  parentPath: string,
  opt: KifuCreationOptions,
): AsyncResult<string, FsError> {
  return attempt(() => fs.createKifuFile(parentPath, opt.fileName, createInitialJKFData(opt)));
}

export function createKifuFromJkf(
  parentPath: string,
  fileName: string,
  jkf: JKFData,
): AsyncResult<string, FsError> {
  return attempt(() => fs.createKifuFile(parentPath, fileName, jkf));
}

export function importKifu(
  parentPath: string,
  fileName: string,
  raw: string,
): AsyncResult<string, FsError> {
  return attempt(() => fs.importKifuFile(parentPath, fileName, parseKifuStringToJKF(raw).jkf));
}

export function createDir(parentPath: string, dirName: string): AsyncResult<string, FsError> {
  return attempt(() => fs.createDirectory(parentPath, dirName));
}

export function removeFile(path: string): AsyncResult<void, FsError> {
  return attempt(async () => {
    await fs.deleteFile(path);
  });
}

export function removeDir(path: string): AsyncResult<void, FsError> {
  return attempt(async () => {
    await fs.deleteDirectory(path);
  });
}

export function renameFile(path: string, newName: string): AsyncResult<string, FsError> {
  return attempt(() => fs.renameKifuFile(path, newName));
}

export function moveFile(
  path: string,
  destDir: string,
  newName?: string,
): AsyncResult<string, FsError> {
  return attempt(() => fs.mvKifuFile(path, destDir, newName));
}

export function renameDir(path: string, newName: string): AsyncResult<string, FsError> {
  return attempt(() => fs.renameDirectory(path, newName));
}

export function moveDir(
  path: string,
  destParentDir: string,
  newName?: string,
): AsyncResult<string, FsError> {
  return attempt(() => fs.mvDirectory(path, destParentDir, newName));
}
