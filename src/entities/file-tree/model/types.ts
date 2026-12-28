import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuCreationOptions, KifuFormat } from "@/entities/kifu/model/kifu";
import type { AsyncResult } from "@/shared/lib/result";
import type { FsError } from "@/entities/file-tree/api/error";
import type { WatchStatus } from "@/entities/file-tree/api/rust-types";

export type FileTreeNode = {
  id: string;
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileTreeNode[];
  /** 走査の上限に達して、`children` に一部の項目がない場合は真 */
  truncated?: boolean;
  lastModified?: Date;
  size?: number;
  kifuInfo?: { format: KifuFormat };
};

type MenuState = { node: FileTreeNode; x: number; y: number } | null;

export type FileConflictRequest =
  | {
      kind: "create_file";
      parentPath: string;
      options: KifuCreationOptions;
    }
  | {
      kind: "import_file";
      parentPath: string;
      fileName: string;
      rawContent: string;
    }
  | {
      kind: "create_directory";
      parentPath: string;
      dirName: string;
    }
  | {
      kind: "rename_file";
      path: string;
      newName: string;
    }
  | {
      kind: "rename_directory";
      path: string;
      newName: string;
    }
  | {
      kind: "move_file";
      path: string;
      destDir: string;
      newName?: string;
    }
  | {
      kind: "move_directory";
      path: string;
      destDir: string;
      newName?: string;
    };

export type FileConflictState = {
  request: FileConflictRequest;
  error: FsError;
};

export type FileTreeState = {
  fileTree: FileTreeNode | null;
  selectedNode: FileTreeNode | null;
  /**
   * 開いている棋譜のパス。盤への表示に失敗した棋譜のパスである場合がある。盤に表示している棋譜の
   * パスは、`entities/game` の `loadedAbsPath` である
   */
  activeKifuPath: string | null;
  /**
   * 棋譜を開いた時点の内容。盤で変更した内容は含まない。
   *
   * 名前の変更と移動では、同じ参照を維持する。棋譜を開き直した場合は、別の参照になる。
   * `GameFileTreeBridge` は、参照を比較して、盤に読み込み直すかどうかを判定する。
   */
  jkfData: JKFData | null;
  kifuFormat: KifuFormat | null;

  expandedNodes: Set<string>;
  isLoading: boolean;
  menu: MenuState;
  renamingPath: string | null;
  creatingDirParentPath: string | null;
  /** ファイルの操作の失敗、またはファイルツリーの取得の失敗 */
  error: FileTreeFailure | null;
  /** 棋譜を開けなかった失敗 */
  kifuError: FsError | null;
  conflict: FileConflictState | null;
};

/**
 * ファイルツリーの失敗。`from` の `operation` は操作の失敗を、`reload` はファイルツリーの取得の
 * 失敗を示す。操作の後の取得の失敗では、操作は完了している
 */
export type FileTreeFailure = {
  from: "operation" | "reload";
  error: FsError;
};

export type FileTreeAction =
  | { type: "loading" }
  | { type: "kifu_loading" }
  | { type: "tree_loaded"; payload: FileTreeNode }
  | { type: "tree_refreshed"; payload: FileTreeNode }
  | { type: "refresh_failed"; payload: FsError }
  | { type: "node_selected"; payload: FileTreeNode | null }
  | {
      type: "kifu_opened";
      payload: {
        path: string;
        jkfData: JKFData;
        format: KifuFormat;
      };
    }
  | { type: "kifu_closed" }
  | { type: "node_expanded"; payload: string }
  | { type: "node_collapsed"; payload: string }
  | { type: "menu_opened"; payload: MenuState }
  | { type: "menu_closed" }
  | { type: "rename_started"; payload: string }
  | { type: "rename_ended" }
  | { type: "create_dir_started"; payload: string }
  | { type: "create_dir_ended" }
  | { type: "nodes_expanded"; payload: string[] }
  | { type: "selected_node_reconciled"; payload: FileTreeNode | null }
  | {
      type: "active_kifu_reconciled";
      payload: {
        path: string | null;
      };
    }
  | { type: "error"; payload: FsError }
  | { type: "reload_failed"; payload: FsError }
  | { type: "load_superseded" }
  | { type: "error_cleared" }
  | { type: "kifu_error"; payload: FsError }
  | { type: "kifu_error_cleared" }
  | { type: "conflict_opened"; payload: FileConflictState }
  | { type: "conflict_closed" };

export type SelectNodeOptions = {
  /**
   * ツリーで開いている棋譜も、読み込み直すかどうか。盤に表示していない棋譜を選択する場合は、真を
   * 指定する
   */
  forceReopen: boolean;
};

/**
 * 作成した記録先の棋譜。`listed` は、ファイルツリーの取得が完了した時点で resolve する。取得に
 * 失敗した場合も resolve する
 */
export type CreatedRecordFile = {
  path: string;
  listed: Promise<void>;
};

/**
 * ファイルツリーの操作。次の失敗は `Err` で返すだけなので、呼び出す側が表示する。その他の失敗は、
 * state にも設定する。
 *
 * - `createNewFile` と `importKifuFile` の、同じ名前の項目がある失敗を除く失敗
 * - `createRecordFile` と `discardRecordFile` の全部の失敗
 * - `createNewDirectory` と `renameNode` の、`isNameInputError` が真を返す失敗
 * - `resolveConflictByRename` の、名前が空の失敗
 */
export type FileTreeActions = {
  /**
   * 項目を選択する。棋譜を選択すると、読み込みの途中の別の棋譜の結果を破棄する。棋譜を開く場合は、
   * `openKifuNode` より先に呼び出す
   */
  selectNode: (node: FileTreeNode | null) => void;

  /**
   * 棋譜を読み込んで、`activeKifuPath` を変更する。`Ok` は、棋譜を開いたこととは限らない。
   * 読み込みの途中で別の棋譜を選択した場合と、フォルダを渡した場合も `Ok` を返す。失敗は
   * `kifuError` にも設定する
   */
  openKifuNode: (node: FileTreeNode) => AsyncResult<void, FsError>;

  /**
   * 棋譜を作成して、絶対パスを返す。ファイルツリーの取得が完了した後に返す。作成した棋譜は
   * 選択しない
   */
  createNewFile: (parentPath: string, options: KifuCreationOptions) => AsyncResult<string, FsError>;

  /**
   * 対局の記録先の棋譜を作成する。フォルダがない場合は、フォルダも作成する。ファイルツリーの取得の
   * 完了を待たない。`selectNodeByAbsPath` は、返した値の `listed` が resolve した後に呼び出す。
   *
   * 同じ名前の棋譜がある場合は、ダイアログを表示しないで `already_exists` を返す。
   */
  createRecordFile: (
    folderPath: string,
    fileName: string,
    jkf: JKFData,
  ) => AsyncResult<CreatedRecordFile, FsError>;

  /**
   * `createRecordFile` で作成した棋譜を削除する。盤が削除する棋譜を表示している場合は、先に
   * `returnTo` の棋譜を開く。`returnTo` が `null` の場合と、開けない場合は、棋譜を閉じる。
   * ファイルがない場合も `Ok` を返す
   */
  discardRecordFile: (absPath: string, returnTo: string | null) => AsyncResult<void, FsError>;

  /**
   * 棋譜のテキストから棋譜を作成して、絶対パスを返す。ファイルツリーの取得が完了した後に返す。
   * 作成した棋譜は選択しない
   */
  importKifuFile: (
    parentPath: string,
    fileName: string,
    rawContent: string,
  ) => AsyncResult<string, FsError>;

  createNewDirectory: (parentPath: string, dirname: string) => AsyncResult<void, FsError>;

  toggleNode: (nodePath: string) => void;

  deleteNode: (node: FileTreeNode) => AsyncResult<void, FsError>;
  renameNode: (node: FileTreeNode, newName: string) => AsyncResult<void, FsError>;

  moveNode: (node: FileTreeNode, destDir: string, newName?: string) => AsyncResult<void, FsError>;

  /**
   * ファイルツリーを取得し直して返す。ワークスペースを開いていない場合は `null` を返す。失敗は
   * `error` にも設定する
   */
  refreshTree: () => AsyncResult<FileTreeNode | null, FsError>;

  openContextMenu: (node: FileTreeNode, x: number, y: number) => void;
  closeContextMenu: () => void;
  startInlineRename: (node: FileTreeNode) => void;
  cancelInlineRename: () => void;
  startCreateDirectory: (parentPath: string) => void;
  cancelCreateDirectory: () => void;

  /** 失敗を `error` に設定する。`conflict` がある間は設定しない */
  pushError: (error: FsError) => void;
  clearError: () => void;
  clearKifuError: () => void;
  closeConflict: () => void;
  /**
   * `conflict` の操作を、別の名前で実行し直す。棋譜を作成した場合は絶対パスを返して、その他の場合は
   * `null` を返す
   */
  resolveConflictByRename: (nextName: string) => AsyncResult<string | null, FsError>;

  /**
   * 項目を選択して、棋譜の場合は開く。項目がファイルツリーにない場合は偽を返す。真は、棋譜を
   * 開いたことを示さない
   */
  selectNodeByAbsPath: (absPath: string, options: SelectNodeOptions) => boolean;
};

type FileTreeStateAndActions = FileTreeState & FileTreeActions;

export type FileTreeContextType = FileTreeStateAndActions & {
  /** 現在のワークスペースの監視の状態 */
  watchStatus: WatchStatus;
};
