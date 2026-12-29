import { useEffect, useRef, useState } from "react";
import { useGame } from "@/entities/game";
import { writesToFileSettled } from "@/entities/kifu/api/write";
import type { KifuHeaderChanges } from "@/entities/kifu/lib/kifuHeaderFields";

/**
 * 棋譜の情報を保存する関数と、保存の状態を返す。
 *
 * 同じファイルへの書き込みを実行している場合は、完了を待ってから保存する。`onSaved` は、保存に成功した時点で呼び出す。
 */
export function useSaveKifuHeader(onSaved: () => void) {
  const { state, rewriteHeader } = useGame();
  const [isSaving, setIsSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const rewriteRef = useRef(rewriteHeader);
  useEffect(() => {
    rewriteRef.current = rewriteHeader;
  });

  const save = async (changes: KifuHeaderChanges) => {
    setIsSaving(true);
    if (state.loadedAbsPath) await writesToFileSettled(state.loadedAbsPath);
    const saved = await rewriteRef.current(changes);
    if (saved.success) {
      onSaved();
      return;
    }
    setFailure(
      `棋譜の情報を保存できませんでした（${saved.error}）。もう一度「保存」を押してください。`,
    );
    setIsSaving(false);
  };

  return { isSaving, failure, clearFailure: () => setFailure(null), save };
}
