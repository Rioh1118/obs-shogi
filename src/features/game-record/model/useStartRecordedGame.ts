import { useCallback } from "react";
import { useFileTree } from "@/entities/file-tree";
import { useGameSession } from "@/entities/game-session";
import { createInFreeName } from "@/features/game-record/lib/createInFreeName";
import { openRecording } from "@/features/game-record/lib/recording";
import type { GameRecordContextValue } from "@/features/game-record/model/types";
import type { RecordWriter } from "@/features/game-record/model/useRecordWriter";

export function useStartRecordedGame({
  currentRef,
  publish,
  discard,
  returnToBoard,
}: RecordWriter): GameRecordContextValue["startRecordedGame"] {
  const { start, startRefusal } = useGameSession();
  const { createRecordFile, selectNodeByAbsPath, activeKifuPath } = useFileTree();

  return useCallback(
    async (request, target) => {
      const previous = currentRef.current;
      if (previous?.holding && previous.over) await previous.released;

      const refusal = await startRefusal();
      if (refusal !== null) return { refusal, undiscardedPath: null };

      const current = currentRef.current;
      if (current?.holding && !current.over) {
        return { refusal: "recording", undiscardedPath: null };
      }

      const pressedAt = new Date();
      const recording = openRecording(request.settings, target, activeKifuPath, pressedAt);
      const initial = recording.latest;
      currentRef.current = recording;
      publish();

      const created = await createInFreeName(createRecordFile, recording, initial, pressedAt);
      recording.creating = false;
      if (!created.success) {
        recording.createFailure = created.error;
        returnToBoard(recording);
        return null;
      }
      const { path, listed } = created.data;
      recording.absPath = path;
      recording.written = initial;
      publish();

      const starting = start(request);
      void listed.then(() => {
        if (currentRef.current === recording && recording.holding && !recording.discarding) {
          selectNodeByAbsPath(path, { forceReopen: false });
        }
      });

      const refused = await starting;
      if (refused === null) return null;

      await discard(recording);
      if (currentRef.current === recording) {
        currentRef.current = previous;
        publish();
      }
      return { refusal: refused, undiscardedPath: recording.undiscardedPath };
    },
    [
      currentRef,
      publish,
      discard,
      returnToBoard,
      start,
      startRefusal,
      createRecordFile,
      selectNodeByAbsPath,
      activeKifuPath,
    ],
  );
}
