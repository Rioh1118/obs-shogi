/**
 * アプリの更新の状態。
 *
 * - `idle`: 通知を表示していない
 * - `checking`: 確認中
 * - `available`: 新しいバージョンがある。取得は開始していない
 * - `downloading`: 取得中。`progress` は0から100までの値で、全体の大きさが分からない場合は0のまま
 *   変わらない
 * - `awaitingExit`: Windows だけの状態。取得は完了したが、`unsavedInputs`（保存していない入力）か、
 *   完了していない書き込み（`writing`）があるので、適用を待っている
 * - `installing`: 署名の検証と置き換えを実行している
 * - `ready`: 置き換えが完了して、再起動を待っている
 * - `error`: 取得または適用に失敗した
 */
export type UpdaterStatus =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "available"; version: string }
  | { phase: "downloading"; progress: number }
  | { phase: "awaitingExit"; unsavedInputs: string[]; writing: boolean }
  | { phase: "installing" }
  | { phase: "ready" }
  | { phase: "error"; failure: UpdaterFailure };

/**
 * 更新の失敗。`download` は取得中の失敗で、ディスクのアプリは変わっていない。`install` は、署名の
 * 検証か置き換えの失敗で、ディスクのアプリが起動できない状態になっている場合がある。`detail` は
 * プラグインが返した文で、原因の判定に使用しない。
 */
export type UpdaterFailure = {
  stage: "download" | "install";
  detail: string;
};

/**
 * `updater.json` の内容。`skippedVersion` は通知しないバージョン、`lastCheckedMs` は、最後に確認が
 * 成功した時刻（UNIX 時間のミリ秒）である。
 */
export type UpdaterState = {
  skippedVersion: string | null;
  lastCheckedMs: number | null;
};

/**
 * 「更新を確認」の結果。`foundButSkipped` は、新しいバージョンが、通知しない設定の
 * バージョンであることを表す。
 */
export type ManualCheckResult =
  | { kind: "upToDate" }
  | { kind: "found"; version: string }
  | { kind: "foundButSkipped"; version: string }
  | { kind: "failed" };

/**
 * アプリの更新の状態と操作。操作の失敗は、例外ではなく `status` または `manualCheck` で表す。ただし
 * `restart` は、再起動できない場合に失敗する。`skipCurrentVersion` と `unskip` の保存の失敗は、ログだけに出力する。
 *
 * - `persisted`: `updater.json` の内容。`null` は、読み込みが完了していないことを表す
 * - `manualCheck`: 「更新を確認」の結果。`null` は、結果がないことを表す
 * - `isChecking`: 確認の実行中であるか。起動した時点の確認でも `true` になる
 * - `downloadAndInstall`: 取得と適用を実行する。取得または適用の実行中の呼び出しでは、何も実行しない
 * - `exitAndInstall`: `awaitingExit` で待っている適用を実行する。Windows では、アプリが終了する。
 *   待つ通知を表示した後に開始した書き込みがある場合は、適用しないで待つ
 * - `dismiss`: 通知を閉じる。次の起動の確認では、同じバージョンを通知する
 * - `skipCurrentVersion`: 通知しているバージョンを、通知しない設定にする
 * - `unskip`: 通知しない設定を解除する
 */
export type UpdaterContextType = {
  status: UpdaterStatus;
  persisted: UpdaterState | null;
  manualCheck: ManualCheckResult | null;
  isChecking: boolean;

  downloadAndInstall: () => Promise<void>;
  exitAndInstall: () => Promise<void>;
  restart: () => Promise<void>;
  dismiss: () => void;
  skipCurrentVersion: () => Promise<void>;
  unskip: () => Promise<void>;
  checkNow: () => Promise<void>;
};
