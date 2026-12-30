import type { AsyncResult } from "@/shared/lib/result";

/**
 * `app.json` の内容。利用者が編集した値と、別のバージョンが書き込んだ値も含む。`null` の値と、
 * 存在しないプロパティは、設定されていないことを示す
 */
export type AppConfig = {
  root_dir: string | null;
  engine_root: string | null;
  last_preset_id?: string | null;

  /**
   * ドックに表示するビューの値を、表示する順に並べた一覧。`resolveDockTabs` で変換してから使用する
   */
  dock_tabs?: string[] | null;
  /**
   * `dock_tabs` を保存した時点で存在したビューの一覧。`dock_tabs` にないビューを利用者が
   * 除外したかどうかの判定に使用する
   */
  dock_tabs_known?: string[] | null;
  /** 起動時に開くタブ。設定されていない場合は `dock_last_tab` を開く */
  dock_startup_tab?: string | null;
  dock_last_tab?: string | null;
  show_evaluation_bar?: boolean | null;
  /** 候補手の表示モード。`resolveAnalysisDisplayMode` で変換してから使用する */
  analysis_display_mode?: string | null;
  /** 作業画面の配置。`resolveWorkspaceLayout` で変換してから使用する */
  workspace_layout?: string | null;
  mate_preset_id?: string | null;
  /** 詰み探索の時間の上限。`resolveMateSearchLimit` で変換してから使用する */
  mate_search_limit?: string | null;
  /** 最近開いた定跡のパス。先頭が最新である。`readRecentBooks` で変換してから使用する */
  book_recent_paths?: string[] | null;
  /** 対局を開始するモーダルの、前回の設定。Rust は内容を検査しない */
  game_start?: Record<string, unknown> | null;
  /**
   * 棋譜を作成するモーダルで、前回作成したフォルダ。ワークスペースからの相対パスで、
   * ワークスペースのフォルダは `""` である。`readRememberedSaveDir` で変換してから使用する
   */
  save_dir_create_file?: string | null;
  /**
   * 課題局面から棋譜を作成するモーダルで、前回作成したフォルダ。形式は `save_dir_create_file` と
   * 同じである
   */
  save_dir_study_position?: string | null;
  /** 最近使用した保存先のフォルダ。先頭が最新である。`readRecentSaveDirs` で変換してから使用する */
  save_dir_recent?: string[] | null;
};

export type DisplayConfigPatch = Pick<
  AppConfig,
  | "dock_tabs"
  | "dock_tabs_known"
  | "dock_startup_tab"
  | "dock_last_tab"
  | "show_evaluation_bar"
  | "analysis_display_mode"
  | "workspace_layout"
  | "book_recent_paths"
>;

export type MateSearchConfigPatch = Pick<AppConfig, "mate_preset_id" | "mate_search_limit">;

export type GameStartConfigPatch = Pick<AppConfig, "game_start" | "save_dir_recent">;

export type SaveDirConfigPatch = Pick<
  AppConfig,
  "save_dir_create_file" | "save_dir_study_position" | "save_dir_recent"
>;

/** `force` が真の場合は、設定にフォルダがあっても、フォルダを選択するダイアログを表示する */
export type ChooseOpts = { force?: boolean };

/** 設定の読み込みまたは保存の失敗。`hint` は利用者が次に実行する操作、`detail` はエラーの内容である */
export type AppConfigFailure = { title: string; hint: string; detail: string };

export type ConfigState = {
  config: AppConfig | null;
  isLoading: boolean;
  error: AppConfigFailure | null;
};

export type ConfigAction =
  | { type: "loading" }
  | { type: "loaded"; payload: AppConfig }
  | { type: "settled" }
  // TODO(#249): `chooseRootDir` と `setLastPresetId` の失敗を、`error` に設定しないで呼び出し側に
  // 返す
  | { type: "error"; payload: AppConfigFailure };

/**
 * 設定と、設定を変更する関数。
 *
 * `error` は、`app.json` を読み込めなかった場合、`chooseRootDir` が失敗した場合、
 * `setLastPresetId` が失敗した場合だけ設定する。他の関数の失敗は `Err` で返す。
 */
export type AppConfigContextType = ConfigState & {
  /**
   * ワークスペースのフォルダを利用者に選択させて、選択したパスを返す。取り消された場合と失敗した
   * 場合は `null` を返す。失敗した場合は `error` を設定する。
   */
  chooseRootDir: (opts?: ChooseOpts) => Promise<string | null>;
  /**
   * エンジンのフォルダを利用者に選択させて、選択したパスを返す。取り消された場合は `Ok(null)` を
   * 返す。`Err` は失敗の理由だけを含む。
   */
  chooseEngineRoot: (opts?: ChooseOpts) => AsyncResult<string | null, string>;
  /** 設定のワークスペースのパスを変更する。`Err` の場合は、設定が前のパスのまま残る */
  setRootDir: (rootDir: string) => AsyncResult<void, string>;
  /** 選択しているプリセットの ID を保存する。失敗した場合は、reject しないで `error` を設定する */
  setLastPresetId: (presetId: string | null) => Promise<void>;
  /**
   * `patch` のプロパティだけを変更して保存する。保存が完了するまで `config` は変わらない。保存の
   * 間も `isLoading` は変わらない
   */
  setDisplayConfig: (patch: DisplayConfigPatch) => AsyncResult<void, string>;
  /** `patch` のプロパティだけを変更して保存する。`Err` は失敗の理由だけを含む */
  setMateSearchConfig: (patch: MateSearchConfigPatch) => AsyncResult<void, string>;
  /** `patch` のプロパティだけを変更して保存する。`Err` は失敗の理由だけを含む */
  setGameStartConfig: (patch: GameStartConfigPatch) => AsyncResult<void, string>;
  /** `patch` のプロパティだけを変更して保存する。`Err` は失敗の理由だけを含む */
  setSaveDirConfig: (patch: SaveDirConfigPatch) => AsyncResult<void, string>;
};
