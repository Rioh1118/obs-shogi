import { useCallback, useMemo } from "react";

import { type PresetId, useEnginePresets } from "@/entities/engine-presets";
import { chunksOf, presetsForList } from "@/features/settings/lib/presetList";
import { ROWS_PER_CHUNK, useNearChunks } from "@/features/settings/model/useNearChunks";
import { usePresetRowFocus } from "@/features/settings/model/usePresetRowFocus";
import PresetRow from "@/features/settings/ui/engine-tab/PresetRow";

type Props = {
  canChange: boolean;
  /** 編集しているプリセット。編集している間は、列を減らして、行を押すと編集の対象を変更する */
  editingId: PresetId | null;
  onEdit: (id: PresetId) => void;
};

export function PresetTable({ canChange, editingId, onEdit }: Props) {
  const { state, selectPreset } = useEnginePresets();
  const compact = editingId !== null;
  const { presets, selectedPresetId } = state;

  const sorted = useMemo(
    () => presetsForList(presets, selectedPresetId),
    [presets, selectedPresetId],
  );
  const chunks = useMemo(() => chunksOf(sorted, ROWS_PER_CHUNK), [sorted]);
  const chunkSizes = useMemo(() => chunks.map((rows) => rows.length), [chunks]);
  const { near, markerRef, heightOf } = useNearChunks(chunkSizes);
  const { tableRef, tabStopId, setFocusId, moveFocus } = usePresetRowFocus(sorted);

  const handleSelect = useCallback((id: PresetId) => void selectPreset(id), [selectPreset]);

  return (
    <div
      className="presetList__table"
      role="grid"
      aria-label="検討プリセット"
      aria-rowcount={sorted.length + 1}
      ref={tableRef}
    >
      <div className="presetList__head" role="row" aria-rowindex={1}>
        <span role="columnheader">名前</span>
        <span role="columnheader">エンジン</span>
        {!compact && (
          <>
            <span className="presetList__wide" role="columnheader">
              評価関数
            </span>
            <span className="presetList__wide" role="columnheader">
              定跡
            </span>
            <span className="presetList__numHead" role="columnheader">
              候補手
            </span>
            <span className="presetList__wide presetList__numHead" role="columnheader">
              Threads
            </span>
            <span className="presetList__wide presetList__numHead" role="columnheader">
              Hash (MB)
            </span>
            <span role="columnheader" aria-label="使用" />
            <span role="columnheader" aria-label="編集" />
          </>
        )}
      </div>

      {chunks.flatMap((rows, index) => {
        const drawn = near.has(index) || rows.some((p) => p.id === tabStopId);
        return [
          <div
            key={`marker-${index}`}
            aria-hidden="true"
            ref={markerRef(index)}
            style={drawn ? undefined : { height: heightOf(index, rows.length) }}
          />,
          ...(drawn
            ? rows.map((p, at) => (
                <PresetRow
                  key={p.id}
                  preset={p}
                  rowIndex={index * ROWS_PER_CHUNK + at + 2}
                  isSelected={p.id === selectedPresetId}
                  isTabStop={p.id === tabStopId}
                  onMove={moveFocus}
                  onFocusRow={setFocusId}
                  isEditing={p.id === editingId}
                  compact={compact}
                  canChange={canChange}
                  onSelect={handleSelect}
                  onEdit={onEdit}
                />
              ))
            : []),
        ];
      })}
      <div aria-hidden="true" ref={markerRef(chunks.length)} />
    </div>
  );
}
