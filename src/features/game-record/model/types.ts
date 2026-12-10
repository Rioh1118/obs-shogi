import type { GameStartRequest, StartRefusal } from "@/entities/game-session";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import type { CursorPath } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";

/** 対局の記録先。どのフォルダに、どの形式で、どの中身から書き始めるか */
export type RecordTarget = {
  /**
   * 記録先の棋譜を作るフォルダの絶対パス。無ければ作る。
   * 棋譜の名前は、対局が始まりきった時に書き手が決める（`recordFileName`）
   */
  folder: string;
  format: KifuFormat;
  /**
   * 対局を始める局面。書き手は、この棋譜の根から `cursor` までの手順を写した棋譜で書き始め
   * （`recordStartJkf`）、対局で決まった手をその後ろへ足す。手合割から始めるなら、
   * その手合割の手の無い棋譜と根を渡す。
   *
   * `cursor` の局面は、対局を始める局面（`GameSettings` の `startSfen` と `initialMoves`）と同じにすること。
   * 食い違うと、最初の手から棋譜に組めず、記録の失敗になる。
   */
  startsFrom: { jkf: JKFData; cursor: CursorPath };
};

/** 記録の書き手のいまの姿。書き手が記録先を持っていなければ `null` */
export type GameRecordView = {
  /** 記録先の棋譜のパス。対局が始まりきって棋譜を作るまでは `null` */
  absPath: string | null;
  /** 書き手が組んだ最新の棋譜。ファイルにまだ届いていないことがある */
  jkf: JKFData;
  /**
   * 記録できなかった理由。`null` でなければ、ファイルが対局から遅れている。
   *
   * 書けなかったときは、次の手で丸ごと書き直して消える。手を棋譜に組めなかったときは、
   * その後の手も足せないので消えない。棋譜を作れなかったときは、対局を中断した旨を持つ。
   */
  failure: string | null;
  /**
   * 始まりきった後に棋譜を作れず、対局を中断したか。`failure` はその旨の文を持つ。
   *
   * 対局のタブが V5（記録できずに中断した）を見分けるのに使う。`absPath` が `null` なだけでは、
   * 始まりきらずに終わった対局（最初の探索でエンジンが落ちたなど）と区別できない
   */
  notCreated: boolean;
  /**
   * `failure` が書けなかったことで、次の手で丸ごと書き直すか。組めなかったときと作れなかったときは `false`。
   * 帯が「書き直します」と言ってよいかを決める
   */
  rewrites: boolean;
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
   * 始まりきったら記録先のフォルダに棋譜を作り、ツリーで選んで盤に開く。作れなかったら対局を中断する。
   *
   * 前の対局の記録先は盤へ返す。始められなかったこと（進行の `view` の `failed`）が分かったときも返す。
   * 解決は進行の `start` と同じく、対局が始まりきるまで待つ。
   *
   * @throws {Error} `target.startsFrom` の局面へ着けないとき（`recordStartJkf`）。記録は差し替えず、対局も始めない
   */
  startRecordedGame: (
    request: GameStartRequest,
    target: RecordTarget,
  ) => Promise<StartRefusal | null>;
};
