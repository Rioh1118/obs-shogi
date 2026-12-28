import type { GameStartRequest, Side, StartRefusal } from "@/entities/game-session";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import type { CursorPath } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";

/** 対局の記録先。`startsFrom` の局面から対局を開始する */
export type RecordTarget = {
  folder: string;
  format: KifuFormat;
  startsFrom: { jkf: JKFData; cursor: CursorPath };
};

/** 現在または直前の対局の記録の状態 */
export type GameRecordView = {
  /** 記録先の絶対パス。作成していない場合と、破棄した場合は `null` */
  absPath: string | null;
  jkf: JKFData;
  /** 利用者が指す対局者 */
  humanSides: readonly Side[];
  /** 記録に失敗した理由。失敗していない場合は `null` */
  failure: string | null;
  /** 次の書き込みで `failure` が解消する可能性があるかどうか。指し手を棋譜に追加できない場合は `false` */
  rewrites: boolean;
  creating: boolean;
  /** 記録先を作成できなかった理由。この場合、対局は開始していない */
  createFailure: string | null;
  /** 対局を開始できなかった後に、削除できなかった記録先の絶対パス */
  undiscardedPath: string | null;
  /** 記録の処理が、記録先の棋譜に書き込む権限を保持しているかどうか。`false` の場合は、盤の編集で書き込める */
  holding: boolean;
};

/** 対局を開始できなかった理由。`"recording"` は、別の記録先の棋譜を作成または削除していることを示す */
export type RecordedStartRefusal = {
  refusal: StartRefusal | "recording";
  undiscardedPath: string | null;
};

/** 対局の記録の状態と、記録する対局を開始する関数 */
export type GameRecordContextValue = {
  /** 記録がない場合は `null` */
  record: GameRecordView | null;
  /**
   * 記録先の棋譜を作成してから、対局を開始する。対局の開始が完了した後に解決する。直前の対局の記録を書き込んでいる場合は、完了を待つ。
   *
   * 記録先を作成できない場合も `null` を返して、理由を `record.createFailure` に設定する。開始を拒否された場合は、作成した棋譜を削除して、理由を返す。
   *
   * @throws `target.startsFrom.cursor` の局面に移動できない場合
   */
  startRecordedGame: (
    request: GameStartRequest,
    target: RecordTarget,
  ) => Promise<RecordedStartRefusal | null>;
};
