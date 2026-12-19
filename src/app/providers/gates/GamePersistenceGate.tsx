import { useMemo, type ReactNode } from "react";
import { useFileTree } from "@/entities/file-tree";
import { GameProvider, type GamePersistence, type MoveGate } from "@/entities/game";
import { saveKifuToFile } from "@/entities/kifu/api/write";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Err } from "@/shared/lib/result";
import { GameFileTreeBridge } from "@/app/providers/bridges/GameFileTreeBridge";

const RECORD_TARGET_REFUSAL =
  "対局中の棋譜は、編集・名前の変更・移動・削除ができません。対局を終えてからにしてください。";

/**
 * 盤の保存先を渡すラッパー。
 *
 * 対局中の着手を通す `MoveGate` と記録先は受け取るだけ。ここで組むと、この gate が
 * `GameSessionProvider` の内側にしか置けなくなり、盤だけを試す場所へ
 * 対局ごと持ち込むことになる（`moveGate` を渡さなければ盤は素通しで指せる）。
 *
 * 盤が記録先（`recordPath`）を開いている間は保存を断る。記録先のファイルを書くのは記録の書き手だけで、
 * 盤が書くと手ごとの消費時間が消える（`docs/spec/features/game-play.md` の「書く時と、書く者」）。
 * 断った編集は、盤が書き込みの失敗として戻す。
 *
 * `hideRecordCommentLine` は、盤が記録先を開いている間だけ盤へ渡す（画面に出さないコメントの行）。
 */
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

  return (
    <GameProvider
      persistence={persistence}
      moveGate={moveGate}
      hideCommentLine={onRecord ? hideRecordCommentLine : undefined}
    >
      <GameFileTreeBridge />
      {children}
    </GameProvider>
  );
}
