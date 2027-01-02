import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";

import type {
  CreatedRecordFile,
  FileConflictRequest,
  FileTreeActions,
  FileTreeContextType,
  FileTreeNode,
  SelectNodeOptions,
} from "@/entities/file-tree/model/types";
import { FileTreeActionsContext, FileTreeContext } from "@/entities/file-tree/model/context";
import { initialState, reducer } from "@/entities/file-tree/model/reducer";

import * as api from "@/entities/file-tree/api/service";
import type { WatchStatus } from "@/shared/api/wire.gen";
import { parseKifu } from "@/entities/kifu/api/parse";
import { whileKifuFilesMove } from "@/entities/kifu/api/write";
import { type KifuCreationOptions } from "@/entities/kifu/model/kifu";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { getBaseName, getParentPath } from "@/shared/lib/path";
import { listenWorkspaceChanges } from "@/entities/file-tree/api/events";
import { findNode, findNodeChain } from "@/entities/file-tree/lib/findNodeChain";
import { isSameTree } from "@/entities/file-tree/lib/sameTree";
import { isSameOrDescendantPath, remapSubtreePath } from "@/entities/file-tree/lib/path";
import { scrollNodeIntoView } from "@/entities/file-tree/lib/scrollNodeIntoView";
import {
  isNameInputError,
  isResolvedByConflictDialog,
  makeFsError,
  type FsError,
} from "@/entities/file-tree/api/error";
import { isProjectRoot } from "@/entities/file-tree/lib/isProjectRoot";
import { Err, Ok, type AsyncResult, type Result } from "@/shared/lib/result";
import { useAppConfig } from "@/entities/app-config";

type Props = {
  rootDir: string | null;
  children: ReactNode;
};

type KifuRequest = { path: string; reading: Promise<unknown> | null };

function kifuParseFailure(path: string, e: unknown): FsError {
  const rawCause = e instanceof Error ? (e as { cause?: unknown }).cause : undefined;
  const cause =
    e instanceof Error
      ? rawCause instanceof Error
        ? `${e.message}\n原因: ${rawCause.message}`
        : e.message
      : String(e);
  return { code: "kifu_parse_failed", message: "failed to parse kifu content", path, cause };
}

async function whileMutating<T>(
  counter: { current: number },
  mutationSeq: { current: number },
  settled: { current: () => void },
  run: () => Promise<T>,
): Promise<T> {
  counter.current += 1;
  mutationSeq.current += 1;
  try {
    return await run();
  } finally {
    counter.current -= 1;
    if (counter.current === 0) settled.current();
  }
}

/** `from` と、その下の棋譜への保存と重ならないように、名前の変更または移動を実行する */
function whilePathMoves<T>(
  from: string,
  run: (movedTo: (to: string) => void) => Promise<T>,
): Promise<T> {
  return whileKifuFilesMove(
    { from, includes: (path) => isSameOrDescendantPath(path, from) },
    (moved) => run((to) => moved((path) => remapSubtreePath(path, from, to) ?? path)),
  );
}

/**
 * ファイルツリーと、開いている棋譜の状態と操作を、`useFileTree` と `useFileTreeActions` に
 * 提供する。`rootDir` が変わると、ファイルツリーを取得し直して、`rootDir` の外にある棋譜を閉じる。
 * `rootDir` の `null` は、ワークスペースを開いていないことを示す。
 */
export function FileTreeProvider({ rootDir, children }: Props) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const { setRootDir } = useAppConfig();
  const pendingRevealPathRef = useRef<string | null>(null);
  const pendingSelectedPathRef = useRef<string | null>(null);
  const selectedNodeRef = useRef(state.selectedNode);
  selectedNodeRef.current = state.selectedNode;
  const activeKifuPathRef = useRef(state.activeKifuPath);
  activeKifuPathRef.current = state.activeKifuPath;
  const fileTreeRef = useRef(state.fileTree);
  fileTreeRef.current = state.fileTree;
  const jkfDataRef = useRef(state.jkfData);
  jkfDataRef.current = state.jkfData;
  const expandedNodesRef = useRef(state.expandedNodes);
  expandedNodesRef.current = state.expandedNodes;
  const requestedKifuRef = useRef<KifuRequest | null>(null);
  const rootDirRef = useRef(rootDir);
  rootDirRef.current = rootDir;
  const fetchSeqRef = useRef(0);
  const oldestUsableFetchSeqRef = useRef(0);
  const latestLoadSeqRef = useRef(0);
  const mutationSeqRef = useRef(0);
  const mutationsInFlightRef = useRef(0);
  const refreshInFlightRef = useRef(false);
  const refreshAgainRef = useRef(false);
  const missedWhileMutatingRef = useRef(false);
  const mutationsSettledRef = useRef(() => {
    if (!missedWhileMutatingRef.current) return;
    missedWhileMutatingRef.current = false;
    void refreshFromOutsideRef.current();
  });
  const refreshFromOutsideRef = useRef<() => Promise<void>>(async () => {});
  const refreshOnFocusRef = useRef<() => Promise<void>>(async () => {});
  const askWatchStatusRef = useRef<() => Promise<WatchStatus>>(async () => "pending");
  const [watch, setWatch] = useState<{ root: string; status: WatchStatus } | null>(null);
  const watchAskSeqRef = useRef(0);

  const revealNodeInCurrentTree = useCallback((absPath: string) => {
    const root = fileTreeRef.current;
    if (!root) return;

    const chain = findNodeChain(root, absPath);
    if (!chain) return;
    const expandPaths = chain
      .slice(0, -1)
      .filter((n) => n.isDirectory)
      .map((n) => n.path);

    dispatch({ type: "nodes_expanded", payload: expandPaths });

    scrollNodeIntoView(absPath);
  }, []);

  const pushError = useCallback((error: FsError) => {
    dispatch({ type: "error", payload: error });
  }, []);

  const pushConflict = useCallback((request: FileConflictRequest, error: FsError) => {
    dispatch({
      type: "conflict_opened",
      payload: { request, error },
    });
  }, []);

  const failWithNotice = useCallback(
    (error: FsError, request: FileConflictRequest) => {
      if (isResolvedByConflictDialog(error.code)) {
        pushConflict(request, error);
      } else {
        pushError(error);
      }
      return Err(error);
    },
    [pushConflict, pushError],
  );

  const failToNameInput = useCallback(
    (error: FsError, request: FileConflictRequest) => {
      if (isResolvedByConflictDialog(error.code)) {
        pushConflict(request, error);
      } else if (!isNameInputError(error.code)) {
        pushError(error);
      }
      return Err(error);
    },
    [pushConflict, pushError],
  );

  const failOutOfConflict = useCallback(
    (error: FsError) => {
      dispatch({ type: "conflict_closed" });
      pushError(error);
      return Err(error);
    },
    [pushError],
  );

  const reconcilePathMutation = useCallback((oldPath: string, nextPath: string) => {
    const selectedPath = pendingSelectedPathRef.current ?? selectedNodeRef.current?.path ?? null;
    if (isSameOrDescendantPath(selectedPath, oldPath)) {
      pendingSelectedPathRef.current = remapSubtreePath(selectedPath, oldPath, nextPath);
    }

    const activePath = activeKifuPathRef.current;
    if (isSameOrDescendantPath(activePath, oldPath)) {
      const nextActiveKifuPath = remapSubtreePath(activePath, oldPath, nextPath);

      dispatch({
        type: "active_kifu_reconciled",
        payload: { path: nextActiveKifuPath },
      });
    }

    pendingRevealPathRef.current = nextPath;
  }, []);

  const kifuReadSettled = useCallback(async (from: string): Promise<void> => {
    for (;;) {
      const request = requestedKifuRef.current;
      if (!request?.reading || !isSameOrDescendantPath(request.path, from)) return;
      await request.reading;
    }
  }, []);

  const discardStartedFetches = useCallback(() => {
    oldestUsableFetchSeqRef.current = fetchSeqRef.current + 1;
  }, []);

  const fetchTree = useCallback(async (root: string) => {
    fetchSeqRef.current += 1;
    const seq = fetchSeqRef.current;
    const mutationSeq = mutationSeqRef.current;

    const res = await api.fetchTree(root);

    const isLatest = seq === fetchSeqRef.current;
    const isMutating = mutationSeq !== mutationSeqRef.current && mutationsInFlightRef.current > 0;
    if (isLatest && isMutating) missedWhileMutatingRef.current = true;

    const isReplaced = seq < oldestUsableFetchSeqRef.current;
    const isCurrent = rootDirRef.current === root && !isMutating && !isReplaced;
    if (isCurrent && res.success) oldestUsableFetchSeqRef.current = seq;

    return { seq, res, isCurrent };
  }, []);

  const loadFileTree = useCallback(async (): AsyncResult<FileTreeNode | null, FsError> => {
    const root = rootDirRef.current;
    if (!root) {
      return Ok(null);
    }
    dispatch({ type: "loading" });
    discardStartedFetches();
    const fetching = fetchTree(root);
    latestLoadSeqRef.current = fetchSeqRef.current;

    const { seq, res, isCurrent } = await fetching;

    if (rootDirRef.current !== root) return Ok(null);
    if (!isCurrent) {
      if (seq === latestLoadSeqRef.current) dispatch({ type: "load_superseded" });
      return res;
    }

    if (!res.success) {
      dispatch({ type: "reload_failed", payload: res.error });
      return Err(res.error);
    }

    fileTreeRef.current = res.data;
    dispatch({ type: "tree_loaded", payload: res.data });
    return Ok(res.data);
  }, [discardStartedFetches, fetchTree]);

  const refreshFromOutside = useCallback(async (): Promise<void> => {
    const root = rootDirRef.current;
    if (!root) return;
    if (mutationsInFlightRef.current > 0) {
      missedWhileMutatingRef.current = true;
      return;
    }
    if (refreshInFlightRef.current) {
      refreshAgainRef.current = true;
      return;
    }
    refreshInFlightRef.current = true;
    const { res, isCurrent } = await fetchTree(root);
    refreshInFlightRef.current = false;

    if (isCurrent) {
      if (!res.success) {
        dispatch({ type: "refresh_failed", payload: res.error });
      } else if (!fileTreeRef.current || !isSameTree(fileTreeRef.current, res.data)) {
        fileTreeRef.current = res.data;
        dispatch({ type: "tree_refreshed", payload: res.data });
      }
    }

    if (refreshAgainRef.current) {
      refreshAgainRef.current = false;
      await refreshFromOutsideRef.current();
    }
  }, [fetchTree]);

  const selectNode = useCallback((node: FileTreeNode | null) => {
    pendingSelectedPathRef.current = null;
    if (!node?.isDirectory) {
      requestedKifuRef.current = node ? { path: node.path, reading: null } : null;
    }
    dispatch({ type: "node_selected", payload: node });
  }, []);

  const findNodeByPath = useCallback((absPath: string): FileTreeNode | null => {
    const root = fileTreeRef.current;
    return root ? findNode(root, absPath) : null;
  }, []);

  const openKifuNode = useCallback(
    async (node: FileTreeNode): AsyncResult<void, FsError> => {
      if (node.isDirectory) return Ok(undefined);

      const fmt = node.kifuInfo?.format;
      if (!fmt) {
        const error = makeFsError("kifu_format_unknown", "kifu format is not resolved", node.path);
        dispatch({ type: "kifu_error", payload: error });
        return Err(error);
      }

      const restoreSelectionToActiveKifu = () => {
        if (selectedNodeRef.current?.path !== node.path) return;

        const activePath = activeKifuPathRef.current;
        selectNode(activePath ? findNodeByPath(activePath) : null);
      };

      dispatch({ type: "kifu_loading" });

      const reading = api.readKifu(node);
      const request: KifuRequest = { path: node.path, reading };
      requestedKifuRef.current = request;
      const readRes = await reading;
      request.reading = null;

      if (requestedKifuRef.current !== request) return Ok(undefined);

      if (!readRes.success) {
        restoreSelectionToActiveKifu();
        dispatch({ type: "kifu_error", payload: readRes.error });
        return Err(readRes.error);
      }

      try {
        const jkfData = parseKifu(readRes.data, fmt);
        activeKifuPathRef.current = node.path;
        dispatch({
          type: "kifu_opened",
          payload: {
            path: node.path,
            jkfData,
            format: fmt,
          },
        });
        return Ok(undefined);
      } catch (e) {
        restoreSelectionToActiveKifu();
        const error = kifuParseFailure(node.path, e);
        dispatch({ type: "kifu_error", payload: error });
        return Err(error);
      }
    },
    [findNodeByPath, selectNode],
  );

  const createNewFile = useCallback(
    (parentPath: string, options: KifuCreationOptions): AsyncResult<string, FsError> =>
      whileMutating(mutationsInFlightRef, mutationSeqRef, mutationsSettledRef, async () => {
        const res = await api.createKifu(parentPath, options);

        if (!res.success) return res;

        pendingRevealPathRef.current = res.data;

        await loadFileTree(); // async-result-ignored: 取得の失敗は loadFileTree が state に設定する
        return Ok(res.data);
      }),
    [loadFileTree],
  );

  const refreshQuietly = useCallback(async (): Promise<void> => {
    const root = rootDirRef.current;
    if (!root) return;
    discardStartedFetches();
    const { res, isCurrent } = await fetchTree(root);
    if (!isCurrent) return;
    if (res.success) {
      fileTreeRef.current = res.data;
      dispatch({ type: "tree_refreshed", payload: res.data });
    } else {
      dispatch({ type: "refresh_failed", payload: res.error });
    }
  }, [discardStartedFetches, fetchTree]);

  const createRecordFile = useCallback(
    (folderPath: string, fileName: string, jkf: JKFData): AsyncResult<CreatedRecordFile, FsError> =>
      whileMutating(mutationsInFlightRef, mutationSeqRef, mutationsSettledRef, async () => {
        let res = await api.createKifuFromJkf(folderPath, fileName, jkf);
        if (!res.success && res.error.code === "not_found") {
          const folder = await api.createDir(getParentPath(folderPath), getBaseName(folderPath));
          if (!folder.success) {
            if (folder.error.code === "already_exists") {
              return Err(
                makeFsError("invalid_type", "record folder is not a directory", folderPath),
              );
            }
            return Err(folder.error);
          }
          res = await api.createKifuFromJkf(folderPath, fileName, jkf);
        }
        if (!res.success) return Err(res.error);

        pendingRevealPathRef.current = res.data;
        const listed = whileMutating(
          mutationsInFlightRef,
          mutationSeqRef,
          mutationsSettledRef,
          refreshQuietly,
        );
        return Ok({ path: res.data, listed });
      }),
    [refreshQuietly],
  );

  const discardRecordFile = useCallback(
    (absPath: string, returnTo: string | null): AsyncResult<void, FsError> =>
      whileMutating(mutationsInFlightRef, mutationSeqRef, mutationsSettledRef, async () => {
        const requested = requestedKifuRef.current?.path ?? null;
        const onBoard =
          requested === absPath || (requested === null && activeKifuPathRef.current === absPath);
        if (onBoard) {
          const back = returnTo === null ? null : findNodeByPath(returnTo);
          let reopened = false;
          if (back !== null && !back.isDirectory) {
            revealNodeInCurrentTree(back.path);
            selectNode(back);
            reopened = (await openKifuNode(back)).success;
          }
          if (!reopened) {
            if (selectedNodeRef.current?.path === absPath) selectNode(null);
            if (activeKifuPathRef.current === absPath) dispatch({ type: "kifu_closed" });
          }
        } else if (selectedNodeRef.current?.path === absPath) {
          selectNode(null);
        }

        const res = await api.removeFile(absPath);
        if (!res.success && res.error.code !== "not_found") return Err(res.error);

        await refreshQuietly();
        return Ok(undefined);
      }),
    [findNodeByPath, openKifuNode, refreshQuietly, revealNodeInCurrentTree, selectNode],
  );

  const importKifuFile = useCallback(
    (parentPath: string, fileName: string, rawContent: string): AsyncResult<string, FsError> =>
      whileMutating(mutationsInFlightRef, mutationSeqRef, mutationsSettledRef, async () => {
        const trimmed = rawContent.trim();
        const res = await api.importKifu(parentPath, fileName, trimmed);

        if (!res.success) return res;

        pendingRevealPathRef.current = res.data;

        await loadFileTree(); // async-result-ignored: 取得の失敗は loadFileTree が state に設定する
        return Ok(res.data);
      }),
    [loadFileTree],
  );

  const createNewDirectory = useCallback(
    (parentPath: string, dirname: string): AsyncResult<void, FsError> =>
      whileMutating(mutationsInFlightRef, mutationSeqRef, mutationsSettledRef, async () => {
        const res = await api.createDir(parentPath, dirname);

        if (!res.success) {
          return failToNameInput(res.error, {
            kind: "create_directory",
            parentPath,
            dirName: dirname,
          });
        }
        pendingRevealPathRef.current = res.data;

        await loadFileTree(); // async-result-ignored: 取得の失敗は loadFileTree が state に設定する
        return Ok(undefined);
      }),
    [failToNameInput, loadFileTree],
  );

  const toggleNode = useCallback((nodePath: string) => {
    if (expandedNodesRef.current.has(nodePath)) {
      dispatch({ type: "node_collapsed", payload: nodePath });
    } else {
      dispatch({ type: "node_expanded", payload: nodePath });
    }
  }, []);

  const deleteNode = useCallback(
    (node: FileTreeNode): AsyncResult<void, FsError> =>
      whileMutating(mutationsInFlightRef, mutationSeqRef, mutationsSettledRef, async () => {
        const res = node.isDirectory
          ? await api.removeDir(node.path)
          : await api.removeFile(node.path);

        if (!res.success) {
          pushError(res.error);
          return Err(res.error);
        }

        if (isSameOrDescendantPath(selectedNodeRef.current?.path, node.path)) {
          selectNode(null);
        }

        if (isSameOrDescendantPath(activeKifuPathRef.current, node.path)) {
          dispatch({ type: "kifu_closed" });
        }

        await loadFileTree(); // async-result-ignored: 取得の失敗は loadFileTree が state に設定する
        return Ok(undefined);
      }),
    [loadFileTree, pushError, selectNode],
  );

  const renameNode = useCallback(
    (node: FileTreeNode, newName: string): AsyncResult<void, FsError> =>
      whileMutating(mutationsInFlightRef, mutationSeqRef, mutationsSettledRef, async () => {
        const isRootRename = node.isDirectory && isProjectRoot(node.path, fileTreeRef.current);

        const renamed = await whilePathMoves(
          node.path,
          async (movedTo): AsyncResult<void, FsError> => {
            await kifuReadSettled(node.path);
            const res = node.isDirectory
              ? await api.renameDir(node.path, newName)
              : await api.renameFile(node.path, newName);

            if (!res.success) {
              return failToNameInput(res.error, {
                kind: node.isDirectory ? "rename_directory" : "rename_file",
                path: node.path,
                newName,
              });
            }

            const nextPath = res.data;
            movedTo(nextPath);

            if (isRootRename) {
              discardStartedFetches();
              const saved = await setRootDir(nextPath);
              if (!saved.success) {
                return failOutOfConflict(makeFsError("config_write_failed", saved.error, nextPath));
              }
              reconcilePathMutation(node.path, nextPath);
              return Ok(undefined);
            }
            flushSync(() => reconcilePathMutation(node.path, nextPath));
            return Ok(undefined);
          },
        );
        if (!renamed.success || isRootRename) return renamed;

        await loadFileTree(); // async-result-ignored: 取得の失敗は loadFileTree が state に設定する
        return Ok(undefined);
      }),
    [
      discardStartedFetches,
      failOutOfConflict,
      failToNameInput,
      kifuReadSettled,
      loadFileTree,
      reconcilePathMutation,
      setRootDir,
    ],
  );

  const moveNode = useCallback(
    (node: FileTreeNode, destDir: string, newName?: string): AsyncResult<void, FsError> =>
      whileMutating(mutationsInFlightRef, mutationSeqRef, mutationsSettledRef, async () => {
        const moved = await whilePathMoves(
          node.path,
          async (movedTo): AsyncResult<void, FsError> => {
            await kifuReadSettled(node.path);
            const res = node.isDirectory
              ? await api.moveDir(node.path, destDir, newName)
              : await api.moveFile(node.path, destDir, newName);

            if (!res.success) {
              return failWithNotice(res.error, {
                kind: node.isDirectory ? "move_directory" : "move_file",
                path: node.path,
                destDir,
                newName,
              });
            }

            movedTo(res.data);
            flushSync(() => reconcilePathMutation(node.path, res.data));
            return Ok(undefined);
          },
        );
        if (!moved.success) return moved;

        await loadFileTree(); // async-result-ignored: 取得の失敗は loadFileTree が state に設定する
        return Ok(undefined);
      }),
    [failWithNotice, kifuReadSettled, reconcilePathMutation, loadFileTree],
  );

  const openContextMenu = useCallback((node: FileTreeNode, x: number, y: number) => {
    dispatch({ type: "menu_opened", payload: { node, x, y } });
  }, []);

  const closeContextMenu = useCallback(() => {
    dispatch({ type: "menu_closed" });
  }, []);

  const startInlineRename = useCallback((node: FileTreeNode) => {
    dispatch({ type: "menu_closed" });
    dispatch({ type: "rename_started", payload: node.path });
  }, []);

  const cancelInlineRename = useCallback(() => {
    dispatch({ type: "rename_ended" });
  }, []);

  const startCreateDirectory = useCallback((parentPath: string) => {
    if (!expandedNodesRef.current.has(parentPath)) {
      dispatch({ type: "node_expanded", payload: parentPath });
    }
    dispatch({ type: "create_dir_started", payload: parentPath });
    dispatch({ type: "menu_closed" });
  }, []);

  const cancelCreateDirectory = useCallback(() => {
    dispatch({ type: "create_dir_ended" });
  }, []);

  const resolveConflictByRename = useCallback(
    async (nextName: string): AsyncResult<void, FsError> => {
      const conflict = state.conflict;
      if (!conflict) return Ok(undefined);

      const trimmed = nextName.trim();
      if (!trimmed) {
        return Err(makeFsError("invalid_name_empty", "name is empty"));
      }

      const closeWhenDone = (result: Result<void, FsError>): Result<void, FsError> => {
        if (result.success) dispatch({ type: "conflict_closed" });
        return result;
      };
      const req = conflict.request;

      switch (req.kind) {
        case "create_directory":
          return closeWhenDone(await createNewDirectory(req.parentPath, trimmed));

        case "rename_file":
        case "rename_directory": {
          const node = findNodeByPath(req.path);
          if (!node) {
            return failOutOfConflict(
              makeFsError("not_found", "rename target is missing", req.path),
            );
          }
          return closeWhenDone(await renameNode(node, trimmed));
        }

        case "move_file":
        case "move_directory": {
          const node = findNodeByPath(req.path);
          if (!node) {
            return failOutOfConflict(makeFsError("not_found", "move target is missing", req.path));
          }
          return closeWhenDone(await moveNode(node, req.destDir, trimmed));
        }
      }
    },
    [state.conflict, failOutOfConflict, createNewDirectory, renameNode, moveNode, findNodeByPath],
  );

  const selectNodeByAbsPath = useCallback(
    (absPath: string, options: SelectNodeOptions): boolean => {
      const node = findNodeByPath(absPath);
      if (!node) {
        return false;
      }

      revealNodeInCurrentTree(absPath);
      selectNode(node);

      if (node.isDirectory) {
        return true;
      }

      const canSkipOpen =
        !options.forceReopen &&
        activeKifuPathRef.current === node.path &&
        jkfDataRef.current !== null;

      if (!canSkipOpen) {
        void openKifuNode(node); // async-result-ignored: 失敗は openKifuNode が kifuError に設定する
      }

      return true;
    },
    [findNodeByPath, openKifuNode, revealNodeInCurrentTree, selectNode],
  );

  const clearError = useCallback(() => {
    dispatch({ type: "error_cleared" });
  }, []);

  const clearKifuError = useCallback(() => {
    dispatch({ type: "kifu_error_cleared" });
  }, []);

  const closeConflict = useCallback(() => {
    dispatch({ type: "conflict_closed" });
  }, []);

  useEffect(() => {
    if (!rootDir) return;
    void loadFileTree(); // async-result-ignored: 取得の失敗は loadFileTree が state に設定する
  }, [rootDir, loadFileTree]);

  const askWatchStatus = useCallback(async (): Promise<WatchStatus> => {
    if (!rootDir) return "pending";
    const seq = ++watchAskSeqRef.current;
    const status = await api.watchStatus(rootDir);
    if (seq === watchAskSeqRef.current) setWatch({ root: rootDir, status });
    return status;
  }, [rootDir]);

  useEffect(() => {
    void askWatchStatus(); // async-result-ignored: 取得に失敗した場合は `pending` が state に入る
  }, [askWatchStatus]);

  const refreshOnFocus = useCallback(async (): Promise<void> => {
    if (rootDir && (await askWatchStatus()) === "watching") return;
    await refreshFromOutside();
  }, [rootDir, askWatchStatus, refreshFromOutside]);

  refreshFromOutsideRef.current = refreshFromOutside;
  refreshOnFocusRef.current = refreshOnFocus;
  askWatchStatusRef.current = askWatchStatus;

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;

    (async () => {
      try {
        const unlistenAll = await listenWorkspaceChanges(
          () => void refreshFromOutsideRef.current(),
          () => void refreshOnFocusRef.current(),
          () => void askWatchStatusRef.current(),
        );
        if (cancelled) {
          unlistenAll();
          return;
        }
        unlisten = unlistenAll;
      } catch (e) {
        console.error("[FILE-TREE] Failed to setup listeners:", e);
      }
    })();

    return () => {
      cancelled = true;
      unlisten?.();
      unlisten = null;
    };
  }, []);

  useEffect(() => {
    if (!rootDir) return;

    if (!isSameOrDescendantPath(requestedKifuRef.current?.path, rootDir)) {
      requestedKifuRef.current = null;
    }

    if (!state.activeKifuPath) return;
    if (isSameOrDescendantPath(state.activeKifuPath, rootDir)) return;

    dispatch({ type: "kifu_closed" });
  }, [rootDir, state.activeKifuPath]);

  useEffect(() => {
    if (!state.fileTree) return;

    const nextSelectedPath = pendingSelectedPathRef.current;
    if (nextSelectedPath) {
      pendingSelectedPathRef.current = null;

      dispatch({
        type: "selected_node_reconciled",
        payload: findNode(state.fileTree, nextSelectedPath),
      });
    }

    const activePath = activeKifuPathRef.current;
    if (activePath && !findNode(state.fileTree, activePath)) {
      dispatch({ type: "kifu_closed" });
    }

    const targetPath = pendingRevealPathRef.current;
    if (targetPath) {
      pendingRevealPathRef.current = null;
      revealNodeInCurrentTree(targetPath);
    }
  }, [state.fileTree, revealNodeInCurrentTree]);

  const watchStatus: WatchStatus =
    watch !== null && watch.root === rootDir ? watch.status : "pending";

  const actions = useMemo<FileTreeActions>(
    () => ({
      selectNode,
      openKifuNode,
      createNewFile,
      createRecordFile,
      discardRecordFile,
      importKifuFile,
      createNewDirectory,
      toggleNode,
      deleteNode,
      refreshTree: loadFileTree,
      renameNode,
      moveNode,
      openContextMenu,
      closeContextMenu,
      startInlineRename,
      cancelInlineRename,
      startCreateDirectory,
      cancelCreateDirectory,
      selectNodeByAbsPath,
      resolveConflictByRename,
      pushError,
      clearError,
      clearKifuError,
      closeConflict,
    }),
    [
      selectNode,
      openKifuNode,
      createNewFile,
      createRecordFile,
      discardRecordFile,
      importKifuFile,
      createNewDirectory,
      toggleNode,
      deleteNode,
      loadFileTree,
      renameNode,
      moveNode,
      openContextMenu,
      closeContextMenu,
      startInlineRename,
      cancelInlineRename,
      startCreateDirectory,
      cancelCreateDirectory,
      selectNodeByAbsPath,
      resolveConflictByRename,
      pushError,
      clearError,
      clearKifuError,
      closeConflict,
    ],
  );

  const value = useMemo<FileTreeContextType>(
    () => ({ ...state, ...actions, watchStatus }),
    [state, actions, watchStatus],
  );

  return (
    <FileTreeActionsContext.Provider value={actions}>
      <FileTreeContext.Provider value={value}>{children}</FileTreeContext.Provider>
    </FileTreeActionsContext.Provider>
  );
}
