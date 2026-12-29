import { useCallback, useMemo, useRef, useState, type RefObject } from "react";
import { useFileTree } from "@/entities/file-tree";
import { saveKifuToFile } from "@/entities/kifu/api/write";
import {
  isSameRecordView,
  recordingView,
  type Recording,
} from "@/features/game-record/lib/recording";
import type { GameRecordView } from "@/features/game-record/model/types";

export type RecordWriter = {
  /** 現在または直前の対局の記録。変更した後は `publish` を呼び出す。 */
  currentRef: RefObject<Recording | null>;
  /** 現在の記録を、画面が読み取る `record` に反映する。 */
  publish: () => void;
  /** `latest` を記録先に書き込む。書き込みは同時に1つだけで、終局の後の書き込みが完了すると、記録先を盤に返す。 */
  flush: (recording: Recording) => void;
  /** 作成した棋譜を削除して、記録先を盤に返す。 */
  discard: (recording: Recording) => Promise<void>;
  /** 記録先のファイルへの書き込みを終了して、盤の編集で書き込めるようにする。 */
  returnToBoard: (recording: Recording) => void;
};

export function useRecordWriter(): { record: GameRecordView | null; writer: RecordWriter } {
  const { discardRecordFile } = useFileTree();
  const currentRef = useRef<Recording | null>(null);
  const [record, setRecord] = useState<GameRecordView | null>(null);

  const publish = useCallback(() => {
    const next = recordingView(currentRef.current);
    setRecord((prev) => (isSameRecordView(prev, next) ? prev : next));
  }, []);

  const returnToBoard = useCallback(
    (recording: Recording) => {
      recording.holding = false;
      recording.release();
      if (currentRef.current === recording) publish();
    },
    [publish],
  );

  const flush = useCallback(
    (recording: Recording) => {
      if (recording.writing) return;
      if (recording.latest === recording.written) {
        if (recording.over && recording.holding) returnToBoard(recording);
        return;
      }
      if (recording.absPath === null) return;

      recording.writing = true;
      const jkf = recording.latest;
      const saved = saveKifuToFile(jkf, recording.absPath, recording.target.format);
      void saved.then((result) => {
        recording.writing = false;
        recording.written = jkf;
        recording.writeFailure = result.success ? null : result.error;
        if (currentRef.current === recording) publish();
        flush(recording);
      });
    },
    [publish, returnToBoard],
  );

  const discard = useCallback(
    async (recording: Recording) => {
      if (recording.discarding) return;
      recording.discarding = true;
      const { absPath } = recording;
      if (absPath !== null) {
        const discarded = await discardRecordFile(absPath, recording.returnTo);
        recording.absPath = null;
        if (!discarded.success) recording.undiscardedPath = absPath;
      }
      returnToBoard(recording);
    },
    [discardRecordFile, returnToBoard],
  );

  const writer = useMemo(
    () => ({ currentRef, publish, flush, discard, returnToBoard }),
    [publish, flush, discard, returnToBoard],
  );
  return { record, writer };
}
