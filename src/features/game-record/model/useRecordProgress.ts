import { useEffect } from "react";
import { useGameSession } from "@/entities/game-session";
import { applyProgress } from "@/features/game-record/lib/recording";
import type { RecordWriter } from "@/features/game-record/model/useRecordWriter";

/** 対局の状態が変わるたびに、現在の記録に反映して、記録先に書き込む。開始しなかった対局の棋譜は削除する。 */
export function useRecordProgress({ currentRef, publish, flush, discard }: RecordWriter): void {
  const { view } = useGameSession();

  useEffect(() => {
    const recording = currentRef.current;
    if (recording === null || !recording.holding || recording.creating) return;

    switch (view.kind) {
      case "starting":
        return;

      case "failed":
        void discard(recording);
        return;

      case "idle":
        if (!recording.started) {
          void discard(recording);
          return;
        }
        recording.over = true;
        flush(recording);
        return;

      case "live":
      case "over":
        applyProgress(recording, view, new Date());
        publish();
        flush(recording);
    }
  }, [view, currentRef, publish, flush, discard]);
}
