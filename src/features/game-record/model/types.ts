import type { GameStartRequest, StartRefusal } from "@/entities/game-session";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import type { JKFData } from "@/entities/kifu/model/jkf";

/** 対局の記録先。どのファイルへ、どの形式で、どの中身から書き始めるか */
export type RecordTarget = {
  absPath: string;
  format: KifuFormat;
  /**
   * 書き始める棋譜。対局で決まった手は、この本譜の最後の手の後ろへ足す。
   *
   * 本譜の局面は、対局を始める局面（`GameSettings` の `startSfen` と `initialMoves`）と同じにすること。
   * 食い違うと、最初の手から棋譜に組めず、記録の失敗になる。
   */
  initialJkf: JKFData;
};

/** 記録の書き手のいまの姿。書き手が記録先を持っていなければ `null` */
export type GameRecordView = {
  absPath: string;
  /** 書き手が組んだ最新の棋譜。ファイルにまだ届いていないことがある */
  jkf: JKFData;
  /**
   * 記録できなかった理由。`null` でなければ、ファイルが対局から遅れている。
   *
   * 書けなかったときは、次の手で丸ごと書き直して消える。手を棋譜に組めなかったときは、
   * その後の手も足せないので消えない。
   */
  failure: string | null;
  /**
   * 書き手が記録先を持っているか。持っている間、記録先のファイルを書くのは書き手だけで、
   * 盤は保存しない。終局して最後の書き込みが返るか、進行が対局を持たなくなると `false` になり、
   * 記録先は普通の棋譜として盤へ返る。
   */
  holding: boolean;
};

export type GameRecordContextValue = {
  record: GameRecordView | null;
  /**
   * 記録先を決めて対局を始める。進行の `start` に断られたら、記録先を持たずにその理由を返す。
   *
   * 前の対局の記録先は盤へ返す。始められなかったこと（進行の `view` の `failed`）が分かったときも返す。
   * 解決は進行の `start` と同じく、対局が始まりきるまで待つ。
   */
  startRecordedGame: (
    request: GameStartRequest,
    target: RecordTarget,
  ) => Promise<StartRefusal | null>;
};
