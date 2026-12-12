/**
 * 更新の状態。遷移は `docs/state-transitions/updater.md` が持つ。
 *
 * `installing` と `ready` は、ディスク上のアプリが入れ替わったかで分ける。
 * plugin は取得が終わった時点で完了の合図を送り、署名の検証も入替もその後に走る。
 * 合図で `ready` を立てると、まだ何も入れ替わっていないのに「いま再起動」が出る。
 */
export type UpdaterStatus =
  | { phase: "idle" }
  | { phase: "checking" }
  /** 新しい版があると分かっている。まだ何も取得していない */
  | { phase: "available"; version: string }
  /** 取得中。`progress` は 0–100 */
  | { phase: "downloading"; progress: number }
  /**
   * Windows だけ。取得は終わったが、適用するとアプリが終わるので、保存していない入力か
   * 終わっていない書き込みがある間は適用しない。`writing` は書き込みが終わっていないか
   */
  | { phase: "awaitingExit"; unsavedInputs: string[]; writing: boolean }
  /** 取得は終わり、署名の検証と入替の最中。取り消せない */
  | { phase: "installing" }
  /** 入替が終わった。走っているプロセスだけが古い */
  | { phase: "ready" }
  | { phase: "error"; failure: UpdaterFailure };

/**
 * 何に失敗したか。文言を決めるのは `stage`。
 *
 * 例外の文字列から原因を当てない。plugin は取得も検証も入替も同じ `String` で返すので、
 * 綴りで場合分けすると plugin の版が上がった日に黙って外れる。
 */
export type UpdaterFailure = {
  /**
   * `download` … 取得の最中。ディスク上のアプリは無傷。
   * `install` … 取得は終わっていた。検証か入替のどちらかで、区別は付かない。
   *   入替の途中だった場合、アプリの実体は失われていることがある
   */
  stage: "download" | "install";
  /** plugin が返した文字列。原因を探す手掛かりで、見出しにしない */
  detail: string;
};

/**
 * 告知をどこまで見せたかの記憶（`updater.json`）
 *
 * 帯を閉じたことはここに残さない。黙らせるのはその起動の間だけ。
 */
export type UpdaterState = {
  /** 告知を出さないと決めた版 */
  skippedVersion: string | null;
  /** 最後に確認が通った時刻（UNIX ミリ秒）。失敗した確認では動かない */
  lastCheckedMs: number | null;
};

/**
 * 手で押した確認の結果。設定の画面が読む。
 *
 * 押した本人に返す答えなので、見つかったことは設定の中で言う。取得と適用は上の帯
 * （`UpdaterScreen`。設定を開いていても、モーダルの上に見える）が持つ。2箇所に置くと
 * 進捗も失敗も二重になるので、設定では帯へ案内するだけにする。
 */
export type ManualCheckResult =
  | { kind: "upToDate" }
  /** 新しい版があり、告知も出る */
  | { kind: "found"; version: string }
  /** 新しい版はあるが、その版は飛ばす設定になっている */
  | { kind: "foundButSkipped"; version: string }
  | { kind: "failed" };

export type UpdaterContextType = {
  status: UpdaterStatus;
  /** `updater.json` を読めるまでは `null` */
  persisted: UpdaterState | null;
  /** 手で押した確認の結果。押すまでは `null` */
  manualCheck: ManualCheckResult | null;
  /** 確認が走っている最中か。自動・手動のどちらでも立つ */
  isChecking: boolean;

  /** 取得して適用する。告知している版を握っているときだけ動く。画面は `available` で呼ぶ */
  downloadAndInstall: () => Promise<void>;
  /** Windows で、適用を待たせている版を適用する。アプリは終わる。書き込みが終わっていなければ適用しない */
  exitAndInstall: () => Promise<void>;
  /** 新しい版で開き直す */
  restart: () => Promise<void>;
  /** 帯を閉じる。次の起動ではまた出る */
  dismiss: () => void;
  /** いま告知している版を、以後出さないようにする */
  skipCurrentVersion: () => Promise<void>;
  /** 飛ばす設定をやめる */
  unskip: () => Promise<void>;
  /** 手で確認する */
  checkNow: () => Promise<void>;
};
