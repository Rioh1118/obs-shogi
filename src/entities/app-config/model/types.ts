import type { AsyncResult } from "@/shared/lib/result";

export type AppConfig = {
  root_dir: string | null;
  ai_root: string | null;
  /**
   * 最後に選んでいたプリセットの ID。意味を持つのは `entities/engine-presets` で、ここは保存するだけ。
   *
   * 型を `entities/engine-presets` の `PresetId` から借りない。借りると、あちらが `useAppConfig` を
   * 読む向きと合わせて2スライスが互いを読む（`src/__tests__/crossSliceImports.ts`）。
   */
  last_preset_id?: string | null;

  /**
   * ドックに出すタブの綴りを、出す順に並べたもの。まだ選んでいなければ欠ける。
   *
   * `DockViewType[]` にしない。設定ファイルは前の版も利用者も書くので、一覧に無い綴りが
   * 混ざる。型で名乗ると、濾さずに画面へ渡した経路が tsc を通る。
   * 濾すのは `resolveDockTabs`（`entities/dock`）。
   */
  dock_tabs?: string[] | null;
  /**
   * `dock_tabs` を選んだときに一覧にあった綴り。欠けていれば「何も知らなかった」と読む。
   *
   * `dock_tabs` に無いことが「外した」を意味するのは、選ぶ機会があったときだけ。
   * これが無いと、後から一覧に足したビューと、利用者が外したビューを見分けられない
   * （`resolveDockTabs`）。
   */
  dock_tabs_known?: string[] | null;
  /** 起動時に開くタブ。欠けていれば `dock_last_tab` を使う */
  dock_startup_tab?: string | null;
  /** 前回開いていたタブ */
  dock_last_tab?: string | null;
  /** 解析の評価値バーを出すか。欠けていれば出さない */
  show_evaluation_bar?: boolean | null;
  /**
   * 解析ビューの候補手の見せ方。欠けていれば既定（`resolveAnalysisDisplayMode`）。
   *
   * 設定の「表示」で選んだ値が残る。
   */
  analysis_display_mode?: string | null;
  /** 詰み探索に使うプリセットの ID。欠けていれば指定なし。型を借りない理由は `last_preset_id` と同じ */
  mate_preset_id?: string | null;
  /** 詰み探索の上限時間の綴り。欠けていれば既定（`resolveMateSearchLimit`） */
  mate_search_limit?: string | null;
  /**
   * 最近開いた定跡のパス。新しいものが先頭。
   *
   * 手で書かれた値も混ざるので、画面に出す前に `readRecentBooks` を通す。
   * 消えたファイルのパスは残す。外付けを繋ぎ忘れただけで一覧から消さないため。
   *
   * 起動時にこれを開き直さない。定跡は GB 級になりうるので、開くのは押されてから
   * （`widgets/book-view/ui/BookEmpty.tsx`）
   */
  book_recent_paths?: string[] | null;
  /**
   * 開始のダイアログで前回「対局を始める」を押した時の値（`docs/spec/features/game-play.md` の「記憶」）。
   *
   * 型を開始のダイアログ（`widgets/game-start`）から借りない。設定ファイルは前の版も利用者も書くので、
   * 中身は読む側が欄ごとに検査する（`readMemory`）。Rust は中身を見ず、知らない欄として読んだまま書き戻す
   */
  game_start?: Record<string, unknown> | null;
  /**
   * 「棋譜を作成」（作成タブとインポートタブで共有）で前回作った場所。ワークスペースからの相対パスで、
   * ワークスペース自身は `""`。利用者も書くので、読む前に `readRememberedSaveDir` を通す
   */
  save_dir_create_file?: string | null;
  /** 「課題局面から棋譜を作成」で前回作った場所。形は `save_dir_create_file` と同じ */
  save_dir_study_position?: string | null;
  /** 最近使った場所（4か所で共有）。新しいものが先頭。読む前に `readRecentSaveDirs` を通す */
  save_dir_recent?: string[] | null;
};

/** `AppConfig` のうち、設定「表示」タブとドックのビューが書き換える欄 */
export type DisplayConfigPatch = Pick<
  AppConfig,
  | "dock_tabs"
  | "dock_tabs_known"
  | "dock_startup_tab"
  | "dock_last_tab"
  | "show_evaluation_bar"
  | "analysis_display_mode"
  | "book_recent_paths"
>;

/** `AppConfig` のうち、設定「エンジン管理」の詰み探索の節が書き換える欄 */
export type MateSearchConfigPatch = Pick<AppConfig, "mate_preset_id" | "mate_search_limit">;

/** `AppConfig` のうち、開始のダイアログが押した時に書き換える欄。記録先は最近使った場所にも足す */
export type GameStartConfigPatch = Pick<AppConfig, "game_start" | "save_dir_recent">;

/** `AppConfig` のうち、保存先の欄が作成に成功した時に書き換える欄 */
export type SaveDirConfigPatch = Pick<
  AppConfig,
  "save_dir_create_file" | "save_dir_study_position" | "save_dir_recent"
>;

export type ChooseOpts = { force?: boolean };

export type ConfigState = {
  config: AppConfig | null;
  isLoading: boolean;
  error: string | null;
};

export type ConfigAction =
  | { type: "loading" }
  | { type: "loaded"; payload: AppConfig }
  /**
   * 失敗を積まずに `isLoading` だけ降ろす。
   *
   * `loading` を立てた関数が失敗を戻り値で返すなら、これを送る。何も送らないと
   * `isLoading` が `true` のまま固定され、それを見て無効化されている操作
   * （`WorkspaceTab` のボタン、`BootRoute` の分岐）がその後ずっと押せなくなる
   */
  | { type: "settled" }
  /**
   * ランタイムから追い出す。設定の読み込みそのものが成立しないときに使う。
   *
   * `RequireRootDir` はこれを見て `/` へ飛ばすので、盤も棋譜も unmount される。
   * 更新の失敗をここへ載せると、呼び出し側が出そうとした失敗が画面に出る前に消える。
   * 更新の失敗は戻り値で返し、`isLoading` は `settled` で降ろす。
   *
   * TODO(#249): `chooseRootDir` と `setLastPresetId` はまだここへ載せている
   */
  | { type: "error"; payload: string };

export type AppConfigContextType = ConfigState & {
  chooseRootDir: (opts?: ChooseOpts) => Promise<string | null>;
  /**
   * エンジンのフォルダを選ばせて、選んだ場所を返す。
   *
   * `Ok(null)` は取り消しで、設定は動いていない。失敗は `Err` で理由だけを返し、`error` に積まない
   */
  chooseAiRoot: (opts?: ChooseOpts) => AsyncResult<string | null, string>;
  /**
   * ワークスペースを差し替える。
   *
   * ルート改名の経路はディスク上の改名を済ませてからここへ来る。`Err` を見落とすと
   * 「ディスクは新しい名前、設定は古い名前」で固定される
   */
  setRootDir: (rootDir: string) => AsyncResult<void, string>;
  setLastPresetId: (presetId: string | null) => Promise<void>;
  /**
   * 表示の設定のうち、渡した欄だけを差し替える。
   *
   * 呼び出し側に `AppConfig` を組ませない。`save_config` はファイルごと置き換えるので、
   * 呼び出し側が知らない欄を `undefined` で書き潰す。
   */
  setDisplayConfig: (patch: DisplayConfigPatch) => AsyncResult<void, string>;
  /** 詰み探索の設定のうち、渡した欄だけを差し替える。失敗は `Err` で返し、`error` に積まない */
  setMateSearchConfig: (patch: MateSearchConfigPatch) => AsyncResult<void, string>;
  /** 開始のダイアログの記憶を書く。失敗は `Err` で返し、`error` に積まない */
  setGameStartConfig: (patch: GameStartConfigPatch) => AsyncResult<void, string>;
  /** 保存先の記憶と最近使った場所を書く。失敗は `Err` で返し、`error` に積まない */
  setSaveDirConfig: (patch: SaveDirConfigPatch) => AsyncResult<void, string>;
};
