import { memo, type KeyboardEvent, type ReactNode } from "react";
import { AlertTriangle, Copy, Pencil, Trash2 } from "lucide-react";

import IconButton from "@/shared/ui/IconButton";
import SoftBreakText from "@/shared/ui/SoftBreakText";

import {
  bookInUse,
  type EnginePreset,
  isPresetConfigured,
  MULTIPV_OPTION,
  type PresetId,
} from "@/entities/engine-presets";
import { cx } from "@/features/settings/lib/cx";
import { fileLabel } from "@/features/settings/lib/fileChoices";
import { getBaseName } from "@/shared/lib/path";
import { engineDefaultOf, savedInt } from "@/features/settings/lib/presetOptionValues";
import { isUnmodified } from "@/shared/lib/keyEvent";

export type RowMoveKey = "ArrowUp" | "ArrowDown" | "Home" | "End";

const MOVE_KEYS: readonly string[] = ["ArrowUp", "ArrowDown", "Home", "End"] satisfies RowMoveKey[];
const isMoveKey = (key: string): key is RowMoveKey => MOVE_KEYS.includes(key);

type Props = {
  preset: EnginePreset;
  rowIndex: number;
  isSelected: boolean;
  isTabStop: boolean;
  onMove: (id: PresetId, key: RowMoveKey) => void;
  onFocusRow: (id: PresetId) => void;
  canChange: boolean;
  canDelete: boolean;
  onSelect: (id: PresetId) => void;
  onEdit: (id: PresetId) => void;
  onDuplicate: (id: PresetId) => void;
  onDelete: (preset: EnginePreset) => void;
};

function formatNumber(value: string | number, unit: string): string {
  const n = Number(value);
  const digits = Number.isFinite(n) ? n.toLocaleString("en-US") : String(value);
  return unit ? `${digits} ${unit}` : digits;
}

function NumberCell({
  preset,
  option,
  unit = "",
}: {
  preset: EnginePreset;
  option: string;
  unit?: string;
}) {
  const saved = savedInt(preset.options, option);
  if (saved !== null) {
    return (
      <span className="presetRow__num" role="cell">
        {formatNumber(saved, unit)}
      </span>
    );
  }

  const byEngine = engineDefaultOf(preset, option);
  return (
    <span className="presetRow__num presetRow__num--default" role="cell">
      {byEngine !== null && <span>{formatNumber(byEngine, unit)}</span>}
      <span className={byEngine === null ? undefined : "presetRow__defaultNote"}>初期値</span>
    </span>
  );
}

function FileCell({
  path,
  label,
  none,
  className,
}: {
  path: string;
  label: string;
  none: string;
  className: string;
}): ReactNode {
  return (
    <span className={cx("presetRow__file", className)} role="cell" title={path || undefined}>
      {path ? <SoftBreakText text={label} /> : none}
    </span>
  );
}

function PresetRow({
  preset,
  rowIndex,
  isSelected,
  isTabStop,
  onMove,
  onFocusRow,
  canChange,
  canDelete,
  onSelect,
  onEdit,
  onDuplicate,
  onDelete,
}: Props) {
  const title = preset.label.trim() || "（無名プリセット）";

  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget || !isUnmodified(e)) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(preset.id);
      return;
    }
    if (isMoveKey(e.key)) {
      e.preventDefault();
      onMove(preset.id, e.key);
    }
  };

  return (
    <div
      className={cx("presetRow", isSelected && "is-selected")}
      role="row"
      aria-rowindex={rowIndex}
      aria-selected={isSelected}
      tabIndex={isTabStop ? 0 : -1}
      data-preset-id={preset.id}
      onClick={() => onSelect(preset.id)}
      onKeyDown={handleKeyDown}
      onFocus={(e) => {
        if (e.target === e.currentTarget) onFocusRow(preset.id);
      }}
    >
      <span className="presetRow__name" role="cell">
        <span className="presetRow__label">{title}</span>
        {isSelected && <span className="presetRow__now">適用中</span>}
        {!isPresetConfigured(preset) && (
          <span className="presetRow__needs">
            <AlertTriangle size={12} aria-hidden="true" />
            要設定
          </span>
        )}
      </span>

      <FileCell
        className="presetRow__engine"
        path={preset.enginePath}
        label={getBaseName(preset.enginePath)}
        none="未設定"
      />
      <FileCell
        className="presetRow__eval"
        path={preset.evalFilePath}
        label={fileLabel(preset.evalFilePath)}
        none="指定しない"
      />

      <span className="presetRow__book" role="cell" title={preset.bookFilePath ?? undefined}>
        {bookInUse(preset) ? "ON" : "OFF"}
      </span>

      <NumberCell preset={preset} option={MULTIPV_OPTION} />
      <NumberCell preset={preset} option="Threads" />
      <NumberCell preset={preset} option="USI_Hash" unit="MB" />

      <span className="presetRow__actions" role="cell" onClick={(e) => e.stopPropagation()}>
        <IconButton
          onClick={() => onEdit(preset.id)}
          ariaLabel="編集"
          title="編集"
          disabled={!canChange}
        >
          <Pencil size={15} />
        </IconButton>
        <IconButton
          onClick={() => onDuplicate(preset.id)}
          ariaLabel="複製"
          title="複製"
          disabled={!canChange}
        >
          <Copy size={15} />
        </IconButton>
        <IconButton
          className="presetRow__delete"
          onClick={() => onDelete(preset)}
          ariaLabel="削除"
          title="削除"
          disabled={!canDelete}
        >
          <Trash2 size={15} />
        </IconButton>
      </span>
    </div>
  );
}

export default memo(PresetRow);
