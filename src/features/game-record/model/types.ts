import type { GameStartRequest, Side, StartRefusal } from "@/entities/game-session";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import type { CursorPath } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";

/** 対局の記録先。どのフォルダに、どの形式で、どの中身から書き始めるか */
export type RecordTarget = {
  /**
   * 記録先の棋譜を作るフォルダの絶対パス。無ければ作る。
   * 棋譜の名前は、押した時に書き手が決める（`recordFileName`）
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
  /** 記録先の棋譜のパス。作っている間と、始められずに消した後は `null` */
  absPath: string | null;
  /** 書き手が組んだ最新の棋譜。ファイルにまだ届いていないことがある */
  jkf: JKFData;
  /**
   * 人が座っている席。押した時の設定から読む。盤は進行が `starting` になる前に記録先を開くことがあるので、
   * 盤の向きと駒台の脇の「起動中…」は進行でなくここを読む
   */
  humanSides: readonly Side[];
  /**
   * 記録できなかった理由。`null` でなければ、ファイルが対局から遅れている。
   *
   * 書けなかったときは、次の手で丸ごと書き直して消える。手を棋譜に組めなかったときは、
   * その後の手も足せないので消えない。
   */
  failure: string | null;
  /**
   * `failure` が書けなかったことで、次の手で丸ごと書き直すか。組めなかったときは `false`。
   * 帯が「書き直します」と言ってよいかを決める
   */
  rewrites: boolean;
  /** 押した後、棋譜を作っている。進行はまだ `start` を受けていないので、対局のタブはこれで V0 を出す */
  creating: boolean;
  /** 棋譜を作れなかった理由。エンジンは起動していない。進行は `idle` のままなので、対局のタブはこれで V4 を出す */
  createFailure: string | null;
  /** 始められずに消そうとして、消せなかった棋譜のパス。V4 の断りが「棋譜は作成していません」と言わないため */
  undiscardedPath: string | null;
  /**
   * 書き手が記録先を持っているか。持っている間、記録先のファイルを書くのは書き手だけで、
   * 盤は保存しない。終局して最後の書き込みが返るか、進行が対局を持たなくなると `false` になり、
   * 記録先は普通の棋譜として盤へ返る。始められなかったときは、棋譜を消してから `false` になる
   */
  holding: boolean;
};

/**
 * 記録を始められなかった理由。作った棋譜を消せなかったら、そのパスも持つ。
 * `recording` は、前の記録の棋譜を作っているか消している最中。待てば通る
 */
export type RecordedStartRefusal = {
  refusal: StartRefusal | "recording";
  undiscardedPath: string | null;
};

export type GameRecordContextValue = {
  record: GameRecordView | null;
  /**
   * 記録先を決めて対局を始める。断られたら、記録先を持たずにその理由を返す。
   * 前の記録の棋譜を作っている間と消している間は、`recording` で断る（進行はまだ前の姿なので、進行は断らない）。
   *
   * 先に記録先のフォルダに棋譜を作り、ツリーで選んで盤に開いてから、進行の `start` を呼ぶ（ADR-0022）。
   * 作れなかったら `start` を呼ばない（`createFailure`）。始められなかったら（`failed`、`start` の断り、
   * 始まりきる前の `idle`）、作った棋譜を消し、盤を押す前の棋譜へ戻す。
   *
   * 解決は進行の `start` と同じく、対局が始まりきるまで待つ。
   *
   * @throws {Error} `target.startsFrom` の局面へ着けないとき（`recordStartJkf`）。記録は差し替えず、対局も始めない
   */
  startRecordedGame: (
    request: GameStartRequest,
    target: RecordTarget,
  ) => Promise<RecordedStartRefusal | null>;
};
