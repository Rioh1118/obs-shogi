import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { EnginePreset, PresetId } from "@/entities/engine-presets";
import { movedRow, type RowMoveKey } from "@/features/settings/lib/presetList";

function drawnRow(table: HTMLElement | null, id: PresetId): HTMLElement | undefined {
  const rows = table?.querySelectorAll<HTMLElement>("[data-preset-id]") ?? [];
  return [...rows].find((el) => el.dataset.presetId === id);
}

/**
 * プリセットの表で、キーの操作によるフォーカスの移動を管理する。
 *
 * `tabStopId` は、Tab キーでフォーカスを受け取る行である。呼び出し側は、この行を常に描画する。移動先の行を描画していない場合は、描画した後にフォーカスを移動する。
 * `moveFocus` と `setFocusId` の参照は変わらない。
 */
export function usePresetRowFocus(presets: readonly EnginePreset[]) {
  const tableRef = useRef<HTMLDivElement | null>(null);
  const [focusId, setFocusId] = useState<PresetId | null>(null);
  const tabStopId = presets.some((p) => p.id === focusId) ? focusId : (presets[0]?.id ?? null);

  const presetsRef = useRef(presets);
  useLayoutEffect(() => {
    presetsRef.current = presets;
  });

  const focusAfterRenderRef = useRef<PresetId | null>(null);
  const moveFocus = useCallback((from: PresetId, key: RowMoveKey) => {
    const rows = presetsRef.current;
    const at = rows.findIndex((p) => p.id === from);
    const id = rows[movedRow(at, rows.length, key)]?.id;
    if (id === undefined) return;
    setFocusId(id);
    const row = drawnRow(tableRef.current, id);
    focusAfterRenderRef.current = row ? null : id;
    row?.focus();
  }, []);

  useEffect(() => {
    const id = focusAfterRenderRef.current;
    if (id === null) return;
    focusAfterRenderRef.current = null;
    drawnRow(tableRef.current, id)?.focus();
  });

  return { tableRef, tabStopId, setFocusId, moveFocus };
}
