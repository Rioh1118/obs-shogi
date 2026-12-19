import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";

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
import type { WatchStatus } from "@/entities/file-tree/api/rust-types";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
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

/** パースの例外を `FsError` にする。`cause` は例外の文言だけで、スタックはノイズが多いので入れない */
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

/**
 * 操作を1つ走らせ、その間だけ数を上げる。
 *
 * 数えるのは、API を呼んでから操作の読み直しが返るまで。この間に外からの読み直しが着くと、
 * 操作が張り替えた `activeKifuPath` を操作の前か後か分からない木で引き、
 * 開いている棋譜を「ツリーに無い」と読んで閉じる。その間の変更は操作の読み直しが拾う。
 * 操作が失敗して読み直さなかったときのために、数が 0 に戻ったら `settled` を呼ぶ
 */
async function whileMutating<T>(
  counter: { current: number },
  loadSeq: { current: number },
  settled: { current: () => void },
  run: () => Promise<T>,
): Promise<T> {
  counter.current += 1;
  // 操作より前に始まった外からの取り直しは、操作が読み直すかに関わらず捨てる。
  // ルートの改名は読み直しを `rootDir` の変化に任せるので、ここで進めないと、
  // 操作が抜けてから読み直しが始まるまでの間に古い木が通る
  loadSeq.current += 1;
  try {
    return await run();
  } finally {
    counter.current -= 1;
    if (counter.current === 0) settled.current();
  }
}

export function FileTreeProvider({ rootDir, children }: Props) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const { setRootDir } = useAppConfig();
  const pendingRevealPathRef = useRef<string | null>(null);
  const pendingSelectedPathRef = useRef<string | null>(null);
  const selectedNodeRef = useRef(state.selectedNode);
  selectedNodeRef.current = state.selectedNode;
  // IPC を跨いだあとの読み出しは ref から行う。`renameNode` / `moveNode` /
  // `deleteNode` はどれも IPC を往復してから選択と開いている棋譜を見る。
  // その間に利用者は別の棋譜を開けるので、closure に閉じ込めた古い値で判断すると
  //
  // - 付け替え: `jkfData` は新しい棋譜・`activeKifuPath` は古い棋譜になり、
  //   保存が**別のファイルへ書かれる**（`GamePersistenceGate` は path で書く）
  // - 削除: 消したフォルダの中に無い棋譜を「中にある」と判定して閉じる
  //
  // 節を引く2つ（`findNodeByPath` / `revealNodeInCurrentTree`）もここから読む。
  // 呼び出し側が握るのは押した時点の関数なので、`createNewFile` を待ってから引くと、
  // 待っている間に届いたツリーが見えず、作ったばかりの棋譜が「無い」と返る。
  const activeKifuPathRef = useRef(state.activeKifuPath);
  activeKifuPathRef.current = state.activeKifuPath;
  // ツリーだけは描画の外からも書く（`loadFileTree`）。描画で書く欄は再描画が
  // 起きてからしか進まないが、読み直しを待った呼び出し側はその前に引く。
  // 2箇所が書いても行き先は同じ `tree_loaded` の payload なので食い違わない
  const fileTreeRef = useRef(state.fileTree);
  fileTreeRef.current = state.fileTree;
  // 操作の関数（`FileTreeActionsContext`）が読む残りの欄。依存に入れると関数が作り直され、
  // 操作だけを受け取るツリーの全行が、開閉や棋譜を開くたびに描き直る
  const jkfDataRef = useRef(state.jkfData);
  jkfDataRef.current = state.jkfData;
  const expandedNodesRef = useRef(state.expandedNodes);
  expandedNodesRef.current = state.expandedNodes;
  // ツリーが開くべき棋譜。読み出しが返った時点でここと違うパスなら、その結果は捨てる。
  //
  // 選択は同期で動くのに、`activeKifuPath` は IPC を跨いだ読み出しが返ってから決まる。
  // 解決の順は棋譜の大きさで前後するので、要求した順に進むとは限らない。
  // 連番ではなくパスで持つのは、捨てる基準が「何番目の要求か」ではなく
  // **「利用者がいまどの棋譜を選んでいるか」**だから。選び直して元の棋譜へ戻った要求は、
  // 番号で見ると古いが、開くべき棋譜としては正しい。
  const requestedKifuPathRef = useRef<string | null>(null);
  // ツリーの取得を始めるたびに進む番号。外からの読み直しは、返った時点で自分より後の取得が
  // 始まっていれば捨てる（古い木で新しい木を上書きしない）
  const loadSeqRef = useRef(0);
  // 飛行中の操作の数（`whileMutating`）
  const mutationsInFlightRef = useRef(0);
  // 外からの取り直しは1本ずつ。走査は大きなワークスペースで重く、合図とフォーカスは
  // ほぼ同時に来うる。取得中に来たきっかけは覚えておくだけにし、返ってから1回取り直す
  const refreshInFlightRef = useRef(false);
  const refreshAgainRef = useRef(false);
  // 操作の途中に来た外からのきっかけ。操作の読み直しは、失敗した操作では走らない
  // （フォーカスでの取り直しも、監視が動いていれば走らない）ので、操作が全部抜けたら1回取り直す
  const missedWhileMutatingRef = useRef(false);
  const mutationsSettledRef = useRef(() => {
    if (!missedWhileMutatingRef.current) return;
    missedWhileMutatingRef.current = false;
    void refreshFromOutsideRef.current();
  });
  const refreshFromOutsideRef = useRef<() => Promise<void>>(async () => {});
  const refreshOnFocusRef = useRef<() => Promise<void>>(async () => {});
  const askWatchStatusRef = useRef<() => Promise<WatchStatus>>(async () => "pending");
  // 監視の具合は、聞いたルートと一緒に持つ。ルートを変えた直後に前のルートの答えが返っても、いまのルートの具合にしない
  const [watch, setWatch] = useState<{ root: string; status: WatchStatus } | null>(null);
  // 最後に聞いた番号。前に聞いた答えが後から返っても、新しい答えを上書きしない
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

  // 失敗をどこへ出すかは、その操作を**起こした場所が出す場所を持っているか**で決まる。
  // 行き先は6つ。名前を持つのは次の3つで、残りは `pushError`（削除と `failOutOfConflict`）、
  // `loadFileTree` の直積み、全部を呼び出し元へ返す `createRecordFile`。
  // → docs/state-transitions/file-tree.md の ※2

  // 通知へ積む。ツリーから直に起こす操作で使う（呼び出し元は出す場所を持たない）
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

  // 呼び出し元へ返す。モーダルの中から起こす操作で使う。
  // あちらは自分の中に出す場所を持っているので、ここでも積むと同じ失敗が
  // 2箇所に別の文言で同時に出る。衝突だけは別名を選ばせる対話が引き取る
  const failToCaller = useCallback(
    (error: FsError, request: FileConflictRequest) => {
      if (isResolvedByConflictDialog(error.code)) {
        pushConflict(request, error);
      }
      return Err(error);
    },
    [pushConflict],
  );

  // 名前の失敗だけ呼び出し元へ返し、残りは通知へ積む。入力欄から起こす操作で使う。
  // 入力欄はその場に残っているので、そこへ出せば打った文字列を捨てずに直せる。
  // state.error に積むと reducer が編集行ごと閉じる（`failure-surfacing.md` の F-14）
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

  // 対話を閉じて通知へ積む。衝突の解決の中断と、ルート改名の設定の書き戻しの失敗で使う。
  // 対話を先に閉じてから積む。開いている間は reducer が `error` を落とすので、閉じずに
  // 積むと失敗がどこにも出ないまま、対話を閉じた時点で痕跡ごと消える
  const failOutOfConflict = useCallback(
    (error: FsError) => {
      dispatch({ type: "conflict_closed" });
      pushError(error);
      return Err(error);
    },
    [pushError],
  );

  const reconcilePathMutation = useCallback((oldPath: string, nextPath: string) => {
    // 読み直しが落ちると選択は古い節のまま残り、張り替え先は保留に居る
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

  /**
   * ツリーを取り直す。操作のあとは必ず待つ。
   *
   * 待たないと、操作が返った時点でツリーが古いままになり、呼び出し側は
   * 「作られていない」画面を描く。読み直しが2本重なると
   * `pendingRevealPathRef` の受け渡しも壊れる。
   *
   * ただし操作の関数は**結果を返さない**。読み直しの失敗はここが
   * `reload_failed` として積むので、返すと同じ失敗が2箇所に出るうえ
   * 「操作に失敗した」という嘘になる
   */
  const loadFileTree = useCallback(async (): AsyncResult<FileTreeNode | null, FsError> => {
    if (!rootDir) {
      return Ok(null);
    }
    dispatch({ type: "loading" });
    loadSeqRef.current += 1;

    const res = await api.fetchTree(rootDir);

    if (!res.success) {
      dispatch({ type: "reload_failed", payload: res.error });
      return Err(res.error);
    }

    // ref は dispatch と同時に進め、描画を待たない。
    //
    // 待つ側（`createNewFile` など）はこの関数が返った直後に節を引くが、そこはまだ
    // 同じ microtask のチェーンの中で、React の再描画は scheduler の macrotask なので
    // 一度も起きていない。描画で書く欄だけに頼ると、待ったのに古いツリーを引く。
    fileTreeRef.current = res.data;
    dispatch({ type: "tree_loaded", payload: res.data });
    return Ok(res.data);
  }, [rootDir]);

  /**
   * アプリの外の変更を受けてツリーを取り直す。`loadFileTree` と違い、利用者の操作に続かない。
   *
   * - 通知と読み込み中の表示に触れない（`tree_refreshed` の doc）
   * - 操作の途中なら取りにいかず、途中に着いた結果も捨てる（`whileMutating` の doc）
   * - 返った時点で後の取得か操作が始まっていたら捨てる
   * - 取得中に来たきっかけは、返ってから1回にまとめて取り直す
   * - 中身が変わっていなければ何もしない。監視は、外のエディタが棋譜を保存しただけでも合図を送る
   */
  const refreshFromOutside = useCallback(async (): Promise<void> => {
    if (!rootDir) return;
    if (mutationsInFlightRef.current > 0) {
      missedWhileMutatingRef.current = true;
      return;
    }
    if (refreshInFlightRef.current) {
      refreshAgainRef.current = true;
      return;
    }
    refreshInFlightRef.current = true;
    loadSeqRef.current += 1;
    const seq = loadSeqRef.current;

    const res = await api.fetchTree(rootDir);
    refreshInFlightRef.current = false;

    if (seq === loadSeqRef.current && mutationsInFlightRef.current === 0) {
      if (!res.success) {
        dispatch({ type: "refresh_failed", payload: res.error });
      } else if (!fileTreeRef.current || !isSameTree(fileTreeRef.current, res.data)) {
        // 描画を待たずに進める理由は `loadFileTree` と同じ
        fileTreeRef.current = res.data;
        dispatch({ type: "tree_refreshed", payload: res.data });
      }
    } else if (mutationsInFlightRef.current > 0) {
      // 取っている間に操作が始まったので捨てた。操作が失敗すると誰も読み直さない
      missedWhileMutatingRef.current = true;
    }

    // 取得中に来たきっかけは、その時点より後の変更を指している。いま返った木はそれを
    // 含まないかもしれないので、1回だけ取り直す。`rootDir` が変わっていても新しいルートで取る
    if (refreshAgainRef.current) {
      refreshAgainRef.current = false;
      await refreshFromOutsideRef.current();
    }
  }, [rootDir]);

  /**
   * 選択を動かす。ツリーが開くべき棋譜も一緒に動き、保留の選択は捨てる。
   *
   * 行の強調は選択を見て、ヘッダのファイル名は盤を見る（`useHeaderCenterInfo`）ので、
   * 2つがずれるとツリーが指す行とヘッダが名乗る名前が別々のファイルになる。
   * 保存は `activeKifuPath` へ行く（`GamePersistenceGate`）。
   *
   * **`node_selected` を撃つ関数はここだけ。** 飛行中の読み出しを捨てる判断は
   * `requestedKifuPathRef` だけを見るので、この関数を通らずに選択を動かすと
   * 「選び直したのに古い読み出しが載る」が戻る。`src/__tests__/kifuOpenTarget.test.ts` が見る。
   *
   * フォルダは宛先を動かさない。開閉の操作であって、棋譜の要求ではない
   */
  const selectNode = useCallback((node: FileTreeNode | null) => {
    pendingSelectedPathRef.current = null;
    if (!node?.isDirectory) {
      requestedKifuPathRef.current = node?.path ?? null;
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

      requestedKifuPathRef.current = node.path;

      /**
       * 開けなかったので、選択を**いまツリーが開いている棋譜**（`activeKifuPath`）へ戻す。
       *
       * 「1つ前の選択」ではない。それはこの要求より古い要求の対象でありうるので、
       * 戻すと、開いてすらいない棋譜が選択されたままになる。
       * 選択が既にこの node から動いているなら、利用者が自分で選び直したあとなので触らない。
       */
      const restoreSelectionToActiveKifu = () => {
        if (selectedNodeRef.current?.path !== node.path) return;

        const activePath = activeKifuPathRef.current;
        selectNode(activePath ? findNodeByPath(activePath) : null);
      };

      dispatch({ type: "kifu_loading" });

      const readRes = await api.readKifu(node);

      // IPC を跨いでいるあいだに宛先が動いていたら、この結果はもう要らない。
      // 書くと、ツリーが選んでいるのとは別の棋譜が `activeKifuPath` に入る。
      // 断りも同じで、開いたのは選び直したあとの棋譜なのに、古い失敗だけが残る。
      // 宛先が動くのは選択が動いたときとワークスペースが変わったときで、どちらも await の
      // あいだにしか起きないので、確認はここ1箇所でよい（このあとの parse から dispatch
      // までは同期で進む）。`Ok` の意味は `types.ts` の `openKifuNode` の doc
      if (requestedKifuPathRef.current !== node.path) return Ok(undefined);

      if (!readRes.success) {
        restoreSelectionToActiveKifu();
        dispatch({ type: "kifu_error", payload: readRes.error });
        return Err(readRes.error);
      }

      try {
        const jkfData = parseKifuContentToJKF(readRes.data, fmt);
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
      whileMutating(mutationsInFlightRef, loadSeqRef, mutationsSettledRef, async () => {
        const res = await api.createKifu(parentPath, options);

        if (!res.success) {
          return failToCaller(res.error, {
            kind: "create_file",
            parentPath,
            options,
          });
        }

        pendingRevealPathRef.current = res.data;

        await loadFileTree(); // async-result-ignored: 読み直しの失敗は loadFileTree が積む
        return Ok(res.data);
      }),
    [failToCaller, loadFileTree],
  );

  /**
   * 利用者の操作に続かない書き込み（対局の記録先）の後の読み直し。`refreshFromOutside` と同じく
   * 通知と読み込み中の表示に触れず、改名の入力欄とメニューを新しい木でも残す
   */
  const refreshQuietly = useCallback(async (): Promise<void> => {
    if (!rootDir) return;
    const tree = await api.fetchTree(rootDir);
    if (tree.success) {
      fileTreeRef.current = tree.data;
      dispatch({ type: "tree_refreshed", payload: tree.data });
    } else {
      dispatch({ type: "refresh_failed", payload: tree.error });
    }
  }, [rootDir]);

  const createRecordFile = useCallback(
    (folderPath: string, fileName: string, jkf: JKFData): AsyncResult<CreatedRecordFile, FsError> =>
      whileMutating(mutationsInFlightRef, loadSeqRef, mutationsSettledRef, async () => {
        let res = await api.createKifuFromJkf(folderPath, fileName, jkf);
        if (!res.success && res.error.code === "not_found") {
          const folder = await api.createDir(getParentPath(folderPath), getBaseName(folderPath));
          if (!folder.success) {
            // フォルダの位置にファイルがある。`already_exists` のまま返すと、呼び出し側が
            // 棋譜の名前の衝突と読んで番号を足し続ける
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
        // 同じ同期の区間で読み直しを始めるので、操作の数が 0 に戻る隙は無い
        const listed = whileMutating(
          mutationsInFlightRef,
          loadSeqRef,
          mutationsSettledRef,
          refreshQuietly,
        );
        return Ok({ path: res.data, listed });
      }),
    [refreshQuietly],
  );

  const discardRecordFile = useCallback(
    (absPath: string, returnTo: string | null): AsyncResult<void, FsError> =>
      whileMutating(mutationsInFlightRef, loadSeqRef, mutationsSettledRef, async () => {
        // 盤を戻してから消す。消してから戻すと、間にようこそ画面を通る。
        // 宛先で見る。利用者が別の棋譜を選んで読んでいる最中は、開いているのが記録先でも、盤はその棋譜へ向かう
        const requested = requestedKifuPathRef.current;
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
        // 外で消されていたなら、消すつもりだったものは無い
        if (!res.success && res.error.code !== "not_found") return Err(res.error);

        await refreshQuietly();
        return Ok(undefined);
      }),
    [findNodeByPath, openKifuNode, refreshQuietly, revealNodeInCurrentTree, selectNode],
  );

  const importKifuFile = useCallback(
    (parentPath: string, fileName: string, rawContent: string): AsyncResult<string, FsError> =>
      whileMutating(mutationsInFlightRef, loadSeqRef, mutationsSettledRef, async () => {
        const trimmed = rawContent.trim();
        const res = await api.importKifu(parentPath, fileName, trimmed);

        if (!res.success) {
          return failToCaller(res.error, {
            kind: "import_file",
            parentPath,
            fileName,
            rawContent: trimmed,
          });
        }

        pendingRevealPathRef.current = res.data;

        await loadFileTree(); // async-result-ignored: 読み直しの失敗は loadFileTree が積む
        return Ok(res.data);
      }),
    [loadFileTree, failToCaller],
  );

  const createNewDirectory = useCallback(
    (parentPath: string, dirname: string): AsyncResult<void, FsError> =>
      whileMutating(mutationsInFlightRef, loadSeqRef, mutationsSettledRef, async () => {
        const res = await api.createDir(parentPath, dirname);

        if (!res.success) {
          return failToNameInput(res.error, {
            kind: "create_directory",
            parentPath,
            dirName: dirname,
          });
        }
        pendingRevealPathRef.current = res.data;

        await loadFileTree(); // async-result-ignored: 読み直しの失敗は loadFileTree が積む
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
      whileMutating(mutationsInFlightRef, loadSeqRef, mutationsSettledRef, async () => {
        const res = node.isDirectory
          ? await api.removeDir(node.path)
          : await api.removeFile(node.path);

        if (!res.success) {
          // 削除は衝突の要求を作れない（別名で解決しようがない）ので、
          // `failWithNotice` の形を借りずに直に積む
          pushError(res.error);
          return Err(res.error);
        }

        if (isSameOrDescendantPath(selectedNodeRef.current?.path, node.path)) {
          selectNode(null);
        }

        if (isSameOrDescendantPath(activeKifuPathRef.current, node.path)) {
          dispatch({ type: "kifu_closed" });
        }

        await loadFileTree(); // async-result-ignored: 読み直しの失敗は loadFileTree が積む
        return Ok(undefined);
      }),
    [loadFileTree, pushError, selectNode],
  );

  const renameNode = useCallback(
    (node: FileTreeNode, newName: string): AsyncResult<void, FsError> =>
      whileMutating(mutationsInFlightRef, loadSeqRef, mutationsSettledRef, async () => {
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

        const isRootRename = node.isDirectory && isProjectRoot(node.path, fileTreeRef.current);
        if (isRootRename) {
          // ここだけ読み直しを起こさない。ルート自体が変わるので、
          // `rootDir` の変化を受ける effect が新しい場所で読み直す。
          // ここで待つと古い `rootDir` を読む
          const saved = await setRootDir(nextPath);
          if (!saved.success) {
            // ディスク上の改名は済んでいる。ここで捨てると「ディスクは新しい名前・
            // 設定は古い名前」で固定され、再起動しても開けない。
            //
            // **tier のために別の code を借りない。** code は tier だけでなく利用者に
            // 見せる一文も決めるので、借りると原因を偽ることになる。`setRootDir` が
            // 落ちる理由は権限とは限らない（ディスク満杯・直列化・IPC 断）
            //
            // 衝突の対話の中から改名し直した経路でもここへ来る。別名は通っている
            // （ディスク上の改名は済んだ）ので、この対話に用は無い
            return failOutOfConflict(makeFsError("config_write_failed", saved.error, nextPath));
          }
          reconcilePathMutation(node.path, nextPath);
          return Ok(undefined);
        }

        reconcilePathMutation(node.path, nextPath);

        await loadFileTree(); // async-result-ignored: 読み直しの失敗は loadFileTree が積む
        return Ok(undefined);
      }),
    [failOutOfConflict, failToNameInput, loadFileTree, reconcilePathMutation, setRootDir],
  );

  const moveNode = useCallback(
    (node: FileTreeNode, destDir: string, newName?: string): AsyncResult<void, FsError> =>
      whileMutating(mutationsInFlightRef, loadSeqRef, mutationsSettledRef, async () => {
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

        const nextPath = res.data;
        reconcilePathMutation(node.path, nextPath);

        await loadFileTree(); // async-result-ignored: 読み直しの失敗は loadFileTree が積む
        return Ok(undefined);
      }),
    [failWithNotice, reconcilePathMutation, loadFileTree],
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
    async (nextName: string): AsyncResult<string | null, FsError> => {
      const conflict = state.conflict;
      if (!conflict) return Ok(null);

      const trimmed = nextName.trim();
      if (!trimmed) {
        // 対話が開いている間 reducer は `error` を落とすので、積んでも出ない。
        // 名前の失敗は対話の `submitError` が出す（`failure-surfacing.md` の F-14）
        return Err(makeFsError("invalid_name_empty", "name is empty"));
      }

      const closeWhenDone = (result: Result<unknown, FsError>): Result<null, FsError> => {
        if (!result.success) return result;
        dispatch({ type: "conflict_closed" });
        return Ok(null);
      };
      const closeWithCreated = (result: Result<string, FsError>): Result<string, FsError> => {
        if (result.success) dispatch({ type: "conflict_closed" });
        return result;
      };

      const req = conflict.request;

      switch (req.kind) {
        case "create_file": {
          const options = { ...req.options, fileName: trimmed };
          return closeWithCreated(await createNewFile(req.parentPath, options));
        }

        case "import_file":
          return closeWithCreated(await importKifuFile(req.parentPath, trimmed, req.rawContent));

        case "create_directory":
          return closeWhenDone(await createNewDirectory(req.parentPath, trimmed));

        case "rename_file":
        case "rename_directory": {
          const node = findNodeByPath(req.path);
          if (!node) {
            // 対象が消えている以上、この対話では直せないので通知へ送る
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
    [
      state.conflict,
      failOutOfConflict,
      createNewFile,
      importKifuFile,
      createNewDirectory,
      renameNode,
      moveNode,
      findNodeByPath,
    ],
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

      // 開き直しを省いてよいかを、ここだけでは決められない。ツリーが握っているのは
      // 「構文として読めた」までで、盤に載ったかは `loadGame` まで来ないと分からない。
      // 載っているかを見られるのは呼び出し側なので、覆せるようにしてある
      // （省略できない理由は `SelectNodeOptions` の doc）。
      //
      // 形式は見ない。`ensure_same_extension` が拡張子を変える改名を断るので、開いている
      // 棋譜の形式は節の形式と揃っている。
      const canSkipOpen =
        !options.forceReopen &&
        activeKifuPathRef.current === node.path &&
        jkfDataRef.current !== null;

      if (!canSkipOpen) {
        void openKifuNode(node); // async-result-ignored: openKifuNode が kifuError に積む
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
    void loadFileTree(); // async-result-ignored: 初回の読み込み。失敗は loadFileTree が積む
  }, [rootDir, loadFileTree]);

  /** 監視がいまのルートの変化を拾えているかを聞き、覚える */
  const askWatchStatus = useCallback(async (): Promise<WatchStatus> => {
    if (!rootDir) return "pending";
    const seq = ++watchAskSeqRef.current;
    const status = await api.watchStatus(rootDir);
    if (seq === watchAskSeqRef.current) setWatch({ root: rootDir, status });
    return status;
  }, [rootDir]);

  // 監視を動かし終えた合図は、購読を張る前に届きうる。ルートが決まったら1回聞く
  useEffect(() => {
    void askWatchStatus(); // async-result-ignored: 聞けなければ `pending` が返り、何も伝えない
  }, [askWatchStatus]);

  /**
   * ウィンドウにフォーカスが戻ったときの読み直し。監視が変化を拾えているなら読み直さない。
   *
   * 監視が動いていれば、離れている間の変化は合図で届いている。読み直すと、
   * フォーカスのたびに同じツリーを全部歩く（5万件で約90ms と 11MB）
   */
  const refreshOnFocus = useCallback(async (): Promise<void> => {
    if (rootDir && (await askWatchStatus()) === "watching") return;
    await refreshFromOutside();
  }, [rootDir, askWatchStatus, refreshFromOutside]);

  // 購読は1度だけ張り、呼ぶ関数は ref から読む。`rootDir` が変わるたびに張り直すと、
  // 張り直しの間に届いた合図を落とす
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
        // 張れなくても、アプリ内の操作のあとの読み直しは動く。外の変更だけが出なくなる
        console.error("[FILE-TREE] Failed to setup listeners:", e);
      }
    })();

    return () => {
      cancelled = true;
      unlisten?.();
      unlisten = null;
    };
  }, []);

  // 開いている棋譜は、いまのワークスペースの中にある。
  //
  // 下の効果はツリーが取れたときにしか棋譜を閉じない。ワークスペースを変えて
  // 取得が失敗すると `reload_failed` はツリーを残すので `activeKifuPath` も
  // 据え置かれ、`GamePersistenceGate` はそのパスへ書き続ける。画面には前の
  // ワークスペースの棋譜が出たまま、1手指すと**別のワークスペースのファイルが
  // 書き換わる。**
  //
  // ツリーの成否を見ずにルートの内側かどうかだけで決める。取得が失敗しても、
  // 新しいルートの外にあるという事実は変わらない。新しいルートが前のルートの親なら
  // 棋譜は内側に残るので、そのときは開いたままでよい。
  useEffect(() => {
    if (!rootDir) return;

    // 飛行中の読み出しも捨てる。そちらはまだ `activeKifuPath` を進めていないので、
    // 下の判定には掛からない。捨てないと、返った時点で前のワークスペースの棋譜が開き、
    // この効果がもう一度走って閉じるまで残る
    if (!isSameOrDescendantPath(requestedKifuPathRef.current, rootDir)) {
      requestedKifuPathRef.current = null;
    }

    if (!state.activeKifuPath) return;
    if (isSameOrDescendantPath(state.activeKifuPath, rootDir)) return;

    dispatch({ type: "kifu_closed" });
  }, [rootDir, state.activeKifuPath]);

  // ツリーが変わったときだけ走らせる。改名と移動はパスの張り替えを読み直しより先に state へ
  // 入れるので、`activeKifuPath` の変化でも走らせると、新しいパスを古いツリーで引いて
  // 「ツリーに無い棋譜」と読み、開いている棋譜を閉じる。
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
