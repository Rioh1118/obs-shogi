import { useCallback, useState } from "react";
import { type EnginePreset, type PresetId, useEnginePresets } from "@/entities/engine-presets";

/**
 * プリセットの削除の確認と、削除の実行の状態を管理する。
 *
 * `pending` は、確認しているプリセットである。確認している間に、削除できない状態（`canDelete` が偽、またはプリセットがない）になった場合は `null` になる。
 */
export function usePresetDeletion(canDelete: boolean) {
  const { state, deletePreset } = useEnginePresets();
  const [pendingId, setPendingId] = useState<PresetId | null>(null);
  const [deletingId, setDeletingId] = useState<PresetId | null>(null);
  const pending = canDelete ? (state.presets.find((p) => p.id === pendingId) ?? null) : null;

  const ask = useCallback((preset: EnginePreset) => setPendingId(preset.id), []);
  const cancel = () => setPendingId(null);

  const confirm = async () => {
    if (!pending) return;
    const { id } = pending;
    setDeletingId(id);
    try {
      await deletePreset(id);
    } finally {
      setDeletingId((current) => (current === id ? null : current));
      setPendingId((current) => (current === id ? null : current));
    }
  };

  return {
    pending,
    isDeleting: pending !== null && deletingId === pending.id,
    ask,
    cancel,
    confirm,
  };
}
