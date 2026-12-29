import { SIDES, type GameSessionView, type GameStartRequest } from "@/entities/game-session";
import type { JKFData } from "@/entities/kifu/model/jkf";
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
import type { GameRecordView, RecordTarget } from "@/features/game-record/model/types";

type PlayedView = Extract<GameSessionView, { kind: "live" | "over" }>;

/** 1局の対局の記録。値は、対局の進行とファイルの書き込みに従って変更する。 */
export type Recording = {
  readonly target: RecordTarget;
  readonly settings: GameStartRequest["settings"];
  /** 対局を開始できない場合に、盤に表示する棋譜の絶対パス。 */
  readonly returnTo: string | null;
  readonly book: RecordBook;
  absPath: string | null;
  /** `book` に追加した指し手の数。 */
  applied: number;
  composeFailure: string | null;
  writeFailure: string | null;
  createFailure: string | null;
  undiscardedPath: string | null;
  creating: boolean;
  started: boolean;
  over: boolean;
  discarding: boolean;
  /** 書き込む棋譜。`written` と同じ値の場合は、書き込みを試行済みである。失敗した理由は `writeFailure` にある。 */
  latest: JKFData;
  written: JKFData | null;
  writing: boolean;
  holding: boolean;
  /** `holding` が `false` になった時点で解決する。 */
  readonly released: Promise<void>;
  readonly release: () => void;
};

/**
 * 記録先のファイルを作成する前の記録を作成する。
 *
 * @throws `target.startsFrom.cursor` の局面に移動できない場合
 */
export function openRecording(
  settings: GameStartRequest["settings"],
  target: RecordTarget,
  returnTo: string | null,
  pressedAt: Date,
): Recording {
  const book = openRecordBook(recordStartJkf(target.startsFrom.jkf, target.startsFrom.cursor));
  stampRecordHeader(book, recordHeaderFields(settings, pressedAt));

  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });

  return {
    target,
    settings,
    returnTo,
    book,
    absPath: null,
    applied: 0,
    composeFailure: null,
    writeFailure: null,
    createFailure: null,
    undiscardedPath: null,
    creating: true,
    started: false,
    over: false,
    discarding: false,
    latest: recordJkf(book),
    written: null,
    writing: false,
    holding: true,
    released,
    release,
  };
}

/**
 * 対局の状態のうち、まだ記録していない開始日時、指し手、終局を記録に追加する。
 *
 * 棋譜に追加できない指し手があった場合は、その後の指し手と終局を追加しない。追加した値がない場合は、`latest` を作成し直さない。
 */
export function applyProgress(recording: Recording, view: PlayedView, now: Date): void {
  const { book } = recording;
  let changed = false;

  if (!recording.started) {
    stampRecordHeader(book, recordStartedFields(now));
    recording.started = true;
    changed = true;
  }
  while (recording.composeFailure === null && recording.applied < view.decidedMoves.length) {
    const decided = view.decidedMoves[recording.applied];
    if (!appendDecidedMove(book, decided)) {
      recording.composeFailure = `対局の手（${decided.usiMove}）を棋譜に書けませんでした。`;
      break;
    }
    recording.applied += 1;
    changed = true;
  }
  if (view.kind === "over" && !recording.over) {
    recording.over = true;
    if (recording.composeFailure === null) {
      appendRecordEnding(book, recordEnding(view));
      stampRecordHeader(book, recordEndFields(now));
      changed = true;
    }
  }
  if (changed) recording.latest = recordJkf(book);
}

export function recordingView(recording: Recording | null): GameRecordView | null {
  if (recording === null) return null;
  const { composeFailure, writeFailure, settings } = recording;
  return {
    absPath: recording.absPath,
    jkf: recording.latest,
    humanSides: SIDES.filter((side) => settings[side].kind === "human"),
    failure: composeFailure ?? writeFailure,
    rewrites: composeFailure === null && writeFailure !== null,
    creating: recording.creating,
    createFailure: recording.createFailure,
    undiscardedPath: recording.undiscardedPath,
    holding: recording.holding,
  };
}

export function isSameRecordView(a: GameRecordView | null, b: GameRecordView | null): boolean {
  if (a === null || b === null) return a === b;
  const { humanSides: sidesA, ...restA } = a;
  const { humanSides: sidesB, ...restB } = b;
  const keys = Object.keys(restA) as (keyof typeof restA)[];
  return keys.every((key) => restA[key] === restB[key]) && sidesA.join() === sidesB.join();
}
