import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { describeFsError, useFileTree } from "@/entities/file-tree";
import { useGameSession, type GameStartRequest, type StartRefusal } from "@/entities/game-session";
import { saveKifuToFile } from "@/entities/kifu/api/write";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { recordFileName } from "../lib/recordFileName";
import {
  appendDecidedMove,
  appendRecordEnding,
  openRecordBook,
  recordJkf,
  stampRecordHeader,
  type RecordBook,
} from "../lib/recordBook";
import { recordEnding } from "../lib/recordEnding";
import { recordEndFields, recordHeaderFields } from "../lib/recordHeader";
import { recordStartJkf } from "../lib/recordStart";
import { GameRecordContext } from "./context";
import type { GameRecordContextValue, GameRecordView, RecordTarget } from "./types";

/** 1局ぶんの記録。`GameRecordProvider` が1つだけ持ち、書き換えるのもそこだけ */
type Recording = {
  target: RecordTarget;
  settings: GameStartRequest["settings"];
  /** 記録先の棋譜のパス。最初の書き込みで棋譜を作るまでは `null` */
  absPath: string | null;
  book: RecordBook;
  /** 進行の `decidedMoves` のうち、棋譜に足した数 */
  applied: number;
  /** 手を棋譜に組めなかった理由。立ったら、その後の手は足さない */
  composeFailure: string | null;
  /** 最後に返った書き込みの失敗。次に書けたら消える */
  writeFailure: string | null;
  /** 棋譜を作れなかった理由。立ったら対局を中断し、記録先を持たない */
  createFailure: string | null;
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
    failure: recording.createFailure ?? recording.composeFailure ?? recording.writeFailure,
    notCreated: recording.createFailure !== null,
    rewrites:
      recording.createFailure === null &&
      recording.composeFailure === null &&
      recording.writeFailure !== null,
    holding: recording.holding,
  };
}

/** 同じ名前の棋譜があったときに、番号を足して作り直す回数の上限 */
const MAX_COPIES = 99;

function createFailureMessage(reason: string): string {
  return `棋譜を作成できなかったので、対局を中断しました（${reason}）。記録先を確認して、もう一度始めてください。`;
}

type CreateRecordFile = ReturnType<typeof useFileTree>["createRecordFile"];

/**
 * 記録先のフォルダに、まだ無い名前で棋譜を作る。同じ名前があれば番号を足して作り直す。
 * 名前の時刻は `startedAt`（始まりきった時点）。返るのは作ったパスか、作れなかった理由
 */
async function createInFreeName(
  createRecordFile: CreateRecordFile,
  recording: Recording,
  jkf: JKFData,
  startedAt: Date,
): AsyncResult<string, string> {
  const { black, white } = recording.settings;
  for (let copy = 1; copy <= MAX_COPIES; copy += 1) {
    const name = recordFileName(startedAt, black, white, recording.target.format, copy);
    const created = await createRecordFile(recording.target.folder, name, jkf);
    if (created.success) return Ok(created.data);
    if (created.error.code !== "already_exists") return Err(describeFsError(created.error.code));
  }
  return Err(describeFsError("already_exists"));
}

/**
 * 対局の記録の書き手。対局が始まりきったら記録先のフォルダに棋譜を作って盤に開き、その後は
 * 決まった手ごとに、記録先のファイルへ丸ごと書く。作っている間に決まった手は、作った直後に書く。
 *
 * **`GameSessionProvider` の内側、盤（`GameProvider`）の外側に置くこと。** 盤が別の棋譜を開いている間も書くので、
 * 盤より長く生きる必要がある。盤に記録の中身を出すのは `GameRecordBridge`。
 *
 * 記録が追うのは、記録を始めた後に進行が持つ対局。進行の対局が替わるのは `start` だけで、
 * `start` を呼ぶのは `startRecordedGame` だけなので、進行の `gameId` は突き合わせない。
 * 終局するか進行が対局を閉じたら（`idle`）、最後の中身を書いてから記録先を盤へ返す。返した後に書くと、
 * 盤の保存と同じファイルに並ぶ。始められなかったら（`failed`）、何も書かずに返す。
 *
 * 書き込みは1本ずつ走らせ、返ったら、その間に増えた手を最新の中身でまとめて書く。
 * 2本を並べると、古い中身が後に着いたときにファイルから後の手が消える（`saveKifuToFile` の doc）。
 */
export function GameRecordProvider({ children }: { children: ReactNode }) {
  const { view, start, abort } = useGameSession();
  const { createRecordFile, selectNodeByAbsPath } = useFileTree();
  const recordingRef = useRef<Recording | null>(null);
  const [record, setRecord] = useState<GameRecordView | null>(null);

  const publish = useCallback(() => {
    setRecord(viewOf(recordingRef.current));
  }, []);

  const returnToBoard = useCallback(
    (recording: Recording) => {
      recording.holding = false;
      recording.release();
      if (recordingRef.current === recording) publish();
    },
    [publish],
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

      recording.writing = true;
      const absPath = recording.absPath;
      if (absPath === null) {
        // 名前の時刻とヘッダの開始日時を、同じ瞬間から組む
        const startedAt = new Date();
        stampRecordHeader(recording.book, recordHeaderFields(recording.settings, startedAt));
        recording.latest = recordJkf(recording.book);
        const jkf = recording.latest;
        const creating = createInFreeName(createRecordFile, recording, jkf, startedAt);
        void creating.then((created) => {
          recording.writing = false;
          if (!created.success) {
            recording.createFailure = createFailureMessage(created.error);
            void abort(); // async-result-ignored: 中断の失敗を出す場所が無い。棋譜が無いことは失敗の文が伝える
            returnToBoard(recording);
            return;
          }
          recording.absPath = created.data;
          recording.written = jkf;
          if (recordingRef.current === recording) {
            publish();
            selectNodeByAbsPath(created.data, { forceReopen: false });
          }
          flush(recording);
        });
        return;
      }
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
    [publish, returnToBoard, createRecordFile, selectNodeByAbsPath, abort],
  );

  useEffect(() => {
    const recording = recordingRef.current;
    if (recording === null || !recording.holding) return;

    if (view.kind === "failed") {
      returnToBoard(recording);
      return;
    }
    if (view.kind === "idle") {
      // 始まりきる前に閉じた対局は、何も書いていない
      if (recording.written === null && !recording.writing) {
        returnToBoard(recording);
        return;
      }
      recording.over = true;
      flush(recording);
      return;
    }
    if (view.kind !== "live" && view.kind !== "over") return;
    // 始まりきらずに終わった対局（最初の探索でエンジンが落ちたなど）には、棋譜を作らない。
    // 始まりきった対局なら、`live` を見た時点で作り始めている
    if (view.kind === "over" && recording.absPath === null && !recording.writing) {
      returnToBoard(recording);
      return;
    }

    let appended = false;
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
  }, [view, publish, flush, returnToBoard]);

  const startRecordedGame = useCallback(
    async (request: GameStartRequest, target: RecordTarget): Promise<StartRefusal | null> => {
      // 始める前に持つ。`start` は対局が始まりきるまで返らず、その間に来た手を書くため。
      // 断られたら前の記録へ戻す。断る理由は前の対局が走っていることなので、その記録はまだ要る
      const previous = recordingRef.current;
      // 前の対局の最後の書き込みを待つ。待たずに差し替えると、前の記録先への書き込みが
      // 盤の保存の断りの外で走る。終わっていない対局は、下の `start` が断る
      if (previous !== null && previous.holding && previous.over) await previous.released;

      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      const book = openRecordBook(recordStartJkf(target.startsFrom.jkf, target.startsFrom.cursor));
      const recording: Recording = {
        target,
        settings: request.settings,
        absPath: null,
        book,
        applied: 0,
        composeFailure: null,
        writeFailure: null,
        createFailure: null,
        latest: recordJkf(book),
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

      const refusal = await start(request);
      if (refusal !== null && recordingRef.current === recording) {
        recordingRef.current = previous;
        publish();
      }
      return refusal;
    },
    [publish, start],
  );

  const value = useMemo<GameRecordContextValue>(
    () => ({ record, startRecordedGame }),
    [record, startRecordedGame],
  );

  return <GameRecordContext.Provider value={value}>{children}</GameRecordContext.Provider>;
}
