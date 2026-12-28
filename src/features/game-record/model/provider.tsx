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

type Recording = {
  target: RecordTarget;
  settings: GameStartRequest["settings"];
  absPath: string | null;
  returnTo: string | null;
  book: RecordBook;
  applied: number;
  composeFailure: string | null;
  writeFailure: string | null;
  createFailure: string | null;
  undiscardedPath: string | null;
  creating: boolean;
  started: boolean;
  discarding: boolean;
  latest: JKFData;
  written: JKFData | null;
  writing: boolean;
  over: boolean;
  ended: boolean;
  holding: boolean;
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
 * 対局の指し手と終局を、記録先の棋譜に書き込む。
 *
 * `GameSessionProvider` の中で、`GameProvider` の外に配置する。棋譜を切り替えても、記録を継続するためである。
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
      if (previous !== null && previous.holding && previous.over) await previous.released;

      const refusal = await startRefusal();
      if (refusal !== null) return { refusal, undiscardedPath: null };

      const current = recordingRef.current;
      if (current !== null && current.holding && !current.over) {
        return { refusal: "recording", undiscardedPath: null };
      }

      const book = openRecordBook(recordStartJkf(target.startsFrom.jkf, target.startsFrom.cursor));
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
      recording.creating = false;
      publish();
      const starting = start(request);
      void listed.then(() => {
        if (recordingRef.current === recording && recording.holding && !recording.discarding) {
          selectNodeByAbsPath(path, { forceReopen: false });
        }
      });
      const refused = await starting;
      if (refused === null) return null;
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
