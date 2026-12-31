import { useCallback, useMemo, type ReactNode } from "react";
import { useFileTree } from "@/entities/file-tree";
import {
  GameProvider,
  editNotSavedNotice,
  type GamePersistence,
  type MoveGate,
} from "@/entities/game";
import { saveKifuToFile } from "@/entities/kifu/api/write";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { Err } from "@/shared/lib/result";
import { GameFileTreeBridge } from "@/app/providers/bridges/GameFileTreeBridge";

const RECORD_TARGET_REFUSAL =
  "対局中の棋譜は、編集・名前の変更・移動・削除ができません。対局を終えてからにしてください。";

export function GamePersistenceGate({
  children,
  moveGate,
  recordPath = null,
  hideRecordCommentLine,
}: {
  children: ReactNode;
  moveGate?: MoveGate;
  recordPath?: string | null;
  hideRecordCommentLine?: (line: string) => boolean;
}) {
  const { activeKifuPath, kifuFormat } = useFileTree();
  const { notify } = useNotify();
  const onRecord = activeKifuPath !== null && activeKifuPath === recordPath;

  const persistence = useMemo<GamePersistence | undefined>(() => {
    if (!activeKifuPath) return undefined;
    if (!kifuFormat) return undefined;

    if (activeKifuPath === recordPath) {
      return {
        absPath: activeKifuPath,
        save: async () => Err(RECORD_TARGET_REFUSAL),
      };
    }

    return {
      absPath: activeKifuPath,
      save: (jkf: JKFData) => saveKifuToFile(jkf, activeKifuPath, kifuFormat),
    };
  }, [activeKifuPath, kifuFormat, recordPath]);

  const notifyMoveNotAdded = useCallback(
    (reason: string) => notify(editNotSavedNotice("指し手を棋譜に追加できませんでした", reason)),
    [notify],
  );

  return (
    <GameProvider
      persistence={persistence}
      moveGate={moveGate}
      hideCommentLine={onRecord ? hideRecordCommentLine : undefined}
      onMoveNotAdded={notifyMoveNotAdded}
    >
      <GameFileTreeBridge />
      {children}
    </GameProvider>
  );
}
