import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { describeFsError, useFileTree, type CreatedRecordFile } from "@/entities/file-tree";
import { useGameSession, type GameStartRequest } from "@/entities/game-session";
import { saveKifuToFile } from "@/entities/kifu/api/write";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { MAX_COPIES, recordFileName } from "@/features/game-record/lib/recordFileName";
import {
  appendDecidedMove,
  appendRecordEnding,
  openRecordBook,
  recordJkf,
  stampRecordHeader,
  type RecordBook,
} from "@/features/game-record/lib/recordBook";
import { recordEnding } from "@/features/game-record/lib/recordEnding";
import {
  recordEndFields,
  recordHeaderFields,
  recordStartedFields,
} from "@/features/game-record/lib/recordHeader";
import { recordStartJkf } from "@/features/game-record/lib/recordStart";
import { GameRecordContext } from "@/features/game-record/model/context";
import type {
  GameRecordContextValue,
  GameRecordView,
  RecordedStartRefusal,
  RecordTarget,
} from "@/features/game-record/model/types";

/** 1局ぶんの記録。`GameRecordProvider` が1つだけ持ち、書き換えるのもそこだけ */
type Recording = {
  target: RecordTarget;
  settings: GameStartRequest["settings"];
  /** 記録先の棋譜のパス。作るまでと、始められずに消した後は `null` */
  absPath: string | null;
  /** 始められなかったときに盤を戻す棋譜。押した時に盤が開いていた棋譜 */
  returnTo: string | null;
  book: RecordBook;
  /** 進行の `decidedMoves` のうち、棋譜に足した数 */
  applied: number;
  /** 手を棋譜に組めなかった理由。立ったら、その後の手は足さない */
  composeFailure: string | null;
  /** 最後に返った書き込みの失敗。次に書けたら消える */
  writeFailure: string | null;
  /** 棋譜を作れなかった理由。立ったら、エンジンを起動していない */
  createFailure: string | null;
  /** 始められずに消そうとして、消せなかった棋譜のパス */
  undiscardedPath: string | null;
  /**
   * 棋譜を作っている。作り終えるまで進行の `start` を呼ばない。
   * 真の間の進行の姿は前の対局のものなので、記録は読まない
   */
  creating: boolean;
  /** `開始日時` を始まりきった時刻で書き直したか */
  started: boolean;
  discarding: boolean;
  latest: JKFData;
  /** 最後に返った書き込みが書いた棋譜。`latest` と違えば、まだ書いていない手がある */
  written: JKFData | null;
  writing: boolean;
  /** もう手が来ない（終局したか、進行が対局を閉じた）。最後の中身を書いたら盤へ返す */
  over: boolean;
  /** 終局の手と `終了日時` を棋譜に足したか */
  ended: boolean;
  holding: boolean;
  /** `holding` が偽になったら解ける */
  released: Promise<void>;
  release: () => void;
};

function viewOf(recording: Recording | null): GameRecordView | null {
  if (recording === null) return null;
  return {
    absPath: recording.absPath,
    jkf: recording.latest,
    humanSides: SIDES.filter((side) => recording.settings[side].kind === "human"),
    failure: recording.composeFailure ?? recording.writeFailure,
    rewrites: recording.composeFailure === null && recording.writeFailure !== null,
    creating: recording.creating,
    createFailure: recording.createFailure,
    undiscardedPath: recording.undiscardedPath,
    holding: recording.holding,
  };
}

const SIDES = ["black", "white"] as const;

/** 欄が全部同じか。`humanSides` は中身で比べる */
function sameView(a: GameRecordView | null, b: GameRecordView | null): boolean {
  if (a === null || b === null) return a === b;
  const keys = Object.keys(a) as (keyof GameRecordView)[];
  return keys.every((key) =>
    key === "humanSides"
      ? a.humanSides.length === b.humanSides.length &&
        a.humanSides.every((side, i) => side === b.humanSides[i])
      : a[key] === b[key],
  );
}

type CreateRecordFile = ReturnType<typeof useFileTree>["createRecordFile"];

/**
 * 記録先のフォルダに、まだ無い名前で棋譜を作る。同じ名前があれば番号を足して作り直す。
 * 名前の時刻は `pressedAt`（押した時点）。返るのは作った棋譜か、作れなかった理由
 */
async function createInFreeName(
  createRecordFile: CreateRecordFile,
  target: RecordTarget,
  settings: GameStartRequest["settings"],
  jkf: JKFData,
  pressedAt: Date,
): AsyncResult<CreatedRecordFile, string> {
  const { black, white } = settings;
  for (let copy = 1; copy <= MAX_COPIES; copy += 1) {
    const name = recordFileName(pressedAt, black, white, target.format, copy);
    const created = await createRecordFile(target.folder, name, jkf);
    if (created.success) return Ok(created.data);
    if (created.error.code !== "already_exists") return Err(describeFsError(created.error.code));
  }
  return Err(describeFsError("already_exists"));
}

/**
 * 対局の記録の書き手。押した時に記録先のフォルダに棋譜を作って盤に開き、
 * 始まりきったら `開始日時` を書き直し、その後は決まった手ごとに、記録先のファイルへ丸ごと書く。
 * 始められなかったら、作った棋譜を消して盤を押す前の棋譜へ戻す。
 *
 * **`GameSessionProvider` の内側、盤（`GameProvider`）の外側に置くこと。** 盤が別の棋譜を開いている間も書くので、
 * 盤より長く生きる必要がある。盤に記録の中身を出すのは `GameRecordBridge`。
 *
 * 記録が追うのは、記録を始めた後に進行が持つ対局。進行の対局が替わるのは `start` だけで、
 * `start` を呼ぶのは `startRecordedGame` だけなので、進行の `gameId` は突き合わせない。
 * 終局するか進行が対局を閉じたら（`idle`）、最後の中身を書いてから記録先を盤へ返す。返した後に書くと、
 * 盤の保存と同じファイルに並ぶ。
 *
 * 書き込みは1本ずつ走らせ、返ったら、その間に増えた手を最新の中身でまとめて書く。
 * 速い対局で1手ごとに書くと、返る前の書き込みが積み上がる（同じファイルへは `saveKifuToFile` が順に送る）。
 */
export function GameRecordProvider({ children }: { children: ReactNode }) {
  const { view, start, startRefusal } = useGameSession();
  const { createRecordFile, discardRecordFile, selectNodeByAbsPath, activeKifuPath } =
    useFileTree();
  const recordingRef = useRef<Recording | null>(null);
  const [record, setRecord] = useState<GameRecordView | null>(null);

  const publish = useCallback(() => {
    const next = viewOf(recordingRef.current);
    setRecord((prev) => (sameView(prev, next) ? prev : next));
  }, []);

  const returnToBoard = useCallback(
    (recording: Recording) => {
      recording.holding = false;
      recording.release();
      if (recordingRef.current === recording) publish();
    },
    [publish],
  );

  /** 始められなかった対局の棋譜を消し、盤を戻す */
  const discard = useCallback(
    async (recording: Recording) => {
      if (recording.discarding) return;
      recording.discarding = true;
      const absPath = recording.absPath;
      if (absPath !== null) {
        const discarded = await discardRecordFile(absPath, recording.returnTo);
        recording.absPath = null;
        if (!discarded.success) recording.undiscardedPath = absPath;
      }
      returnToBoard(recording);
    },
    [discardRecordFile, returnToBoard],
  );

  const flush = useCallback(
    (recording: Recording) => {
      if (recording.writing) return;

      if (recording.latest === recording.written) {
        // 最後の中身まで書き終えたので、普通の棋譜として盤へ返す。
        // 書けなかったときも返す。持ち続けると、記録先は盤から二度と保存できない
        if (recording.over && recording.holding) returnToBoard(recording);
        return;
      }

      const absPath = recording.absPath;
      if (absPath === null) return;
      recording.writing = true;
      const jkf = recording.latest;
      const saved = saveKifuToFile(jkf, absPath, recording.target.format);
      void saved.then((result) => {
        recording.writing = false;
        recording.written = jkf;
        recording.writeFailure = result.success ? null : result.error;
        if (recordingRef.current === recording) publish();
        flush(recording);
      });
    },
    [publish, returnToBoard],
  );

  useEffect(() => {
    const recording = recordingRef.current;
    if (recording === null || !recording.holding || recording.creating) return;

    if (view.kind === "failed") {
      void discard(recording);
      return;
    }
    if (view.kind === "idle") {
      // 始まりきる前に閉じた対局も、始められなかった対局と同じく棋譜を残さない
      if (!recording.started) {
        void discard(recording);
        return;
      }
      recording.over = true;
      flush(recording);
      return;
    }
    if (view.kind !== "live" && view.kind !== "over") return;

    let appended = false;
    if (!recording.started) {
      stampRecordHeader(recording.book, recordStartedFields(new Date()));
      recording.started = true;
      appended = true;
    }
    while (recording.composeFailure === null && recording.applied < view.decidedMoves.length) {
      const decided = view.decidedMoves[recording.applied];
      if (!appendDecidedMove(recording.book, decided)) {
        recording.composeFailure = `対局の手（${decided.usiMove}）を棋譜に書けませんでした。`;
        break;
      }
      recording.applied += 1;
      appended = true;
    }
    // 組めなかった手の後ろに結果を書くと、抜けた手の後に終局したように読める
    if (view.kind === "over" && !recording.ended && recording.composeFailure === null) {
      appendRecordEnding(recording.book, recordEnding(view));
      stampRecordHeader(recording.book, recordEndFields(new Date()));
      recording.ended = true;
      appended = true;
    }
    if (appended) recording.latest = recordJkf(recording.book);
    if (view.kind === "over") recording.over = true;

    publish();
    flush(recording);
  }, [view, publish, flush, discard]);

  const startRecordedGame = useCallback(
    async (
      request: GameStartRequest,
      target: RecordTarget,
    ): Promise<RecordedStartRefusal | null> => {
      const previous = recordingRef.current;
      // 前の対局の最後の書き込みを待つ。待たずに差し替えると、前の記録先への書き込みが
      // 盤の保存の断りの外で走る。終わっていない対局は、下の断りが止める
      if (previous !== null && previous.holding && previous.over) await previous.released;

      // 棋譜を作る前に断りを見る。作ってから断られると、消すまで別の棋譜が盤に出る
      const refusal = await startRefusal();
      if (refusal !== null) return { refusal, undiscardedPath: null };

      // 棋譜を作っている間と、始められなかった棋譜を消している間は、進行はまだ前の姿なので
      // 進行の断りでは止まらない。差し替えると、その記録の棋譜を誰も消さなくなる。
      // ここから `recordingRef` を差し替えるまで await を挟まない。挟むと、同時に押した2本が両方ここを通る
      const current = recordingRef.current;
      if (current !== null && current.holding && !current.over) {
        return { refusal: "recording", undiscardedPath: null };
      }

      const book = openRecordBook(recordStartJkf(target.startsFrom.jkf, target.startsFrom.cursor));
      // 名前の時刻とヘッダの開始日時を、同じ瞬間から組む。開始日時は始まりきった時に書き直す
      const pressedAt = new Date();
      stampRecordHeader(book, recordHeaderFields(request.settings, pressedAt));
      const jkf = recordJkf(book);

      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      const recording: Recording = {
        target,
        settings: request.settings,
        absPath: null,
        returnTo: activeKifuPath,
        book,
        applied: 0,
        composeFailure: null,
        writeFailure: null,
        createFailure: null,
        undiscardedPath: null,
        creating: true,
        started: false,
        discarding: false,
        latest: jkf,
        written: null,
        writing: false,
        over: false,
        ended: false,
        holding: true,
        released,
        release,
      };
      recordingRef.current = recording;
      publish();

      const created = await createInFreeName(
        createRecordFile,
        target,
        request.settings,
        jkf,
        pressedAt,
      );
      if (!created.success) {
        recording.creating = false;
        recording.createFailure = created.error;
        returnToBoard(recording);
        return null;
      }
      const { path, listed } = created.data;
      recording.absPath = path;
      recording.written = jkf;
      // ここから先の進行の姿は、この対局のもの。間に await を挟まずに `start` を呼ぶ。
      // エンジンの準備はツリーの読み直しを待たない（読み直しは棋譜の数に比例して伸びる）
      recording.creating = false;
      publish();
      const starting = start(request);
      // 盤に記録先を開くのは、ツリーに行が載ってから。それまでに始められずに
      // 記録先を消し始めているか、盤へ返していたら開かない
      void listed.then(() => {
        if (recordingRef.current === recording && recording.holding && !recording.discarding) {
          selectNodeByAbsPath(path, { forceReopen: false });
        }
      });
      const refused = await starting;
      if (refused === null) return null;
      // 断りは前の対局が走っていることなので、その記録はまだ要る
      await discard(recording);
      if (recordingRef.current === recording) {
        recordingRef.current = previous;
        publish();
      }
      return { refusal: refused, undiscardedPath: recording.undiscardedPath };
    },
    [
      publish,
      start,
      startRefusal,
      activeKifuPath,
      createRecordFile,
      selectNodeByAbsPath,
      returnToBoard,
      discard,
    ],
  );

  const value = useMemo<GameRecordContextValue>(
    () => ({ record, startRecordedGame }),
    [record, startRecordedGame],
  );

  return <GameRecordContext.Provider value={value}>{children}</GameRecordContext.Provider>;
}
