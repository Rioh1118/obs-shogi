import { memo, type KeyboardEvent, type ReactNode } from "react";
import { AlertTriangle, Pencil } from "lucide-react";

import Button from "@/shared/ui/Button/Button";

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
import { isRowMoveKey, type RowMoveKey } from "@/features/settings/lib/presetList";
import { engineDefaultOf, savedInt } from "@/features/settings/lib/presetOptionValues";
import { isUnmodified } from "@/shared/lib/keyEvent";

type Props = {
  preset: EnginePreset;
  rowIndex: number;
  isSelected: boolean;
  isEditing: boolean;
  compact: boolean;
  isTabStop: boolean;
  onMove: (id: PresetId, key: RowMoveKey) => void;
  onFocusRow: (id: PresetId) => void;
  canChange: boolean;
  onSelect: (id: PresetId) => void;
  onEdit: (id: PresetId) => void;
};

function formatNumber(value: string | number): string {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString("en-US") : String(value);
}

function NumberCell({
  preset,
  option,
  className,
}: {
  preset: EnginePreset;
  option: string;
  className?: string;
}) {
  const saved = savedInt(preset.options, option);
  if (saved !== null) {
    return (
      <span className={cx("presetRow__num", className)} role="cell">
        {formatNumber(saved)}
      </span>
    );
  }

  const byEngine = engineDefaultOf(preset, option);
  return (
    <span
      className={cx("presetRow__num presetRow__num--default", className)}
      role="cell"
      title="エンジンの初期値"
    >
      {byEngine === null ? "初期値" : formatNumber(byEngine)}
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
    <span
      className={cx("presetRow__file", className, !path && "presetRow__none")}
      role="cell"
      title={path || undefined}
    >
      {path ? label : none}
    </span>
  );
}

function PresetRow({
  preset,
  rowIndex,
  isSelected,
  isEditing,
  compact,
  isTabStop,
  onMove,
  onFocusRow,
  canChange,
  onSelect,
  onEdit,
}: Props) {
  const title = preset.label.trim() || "（無名プリセット）";

  const bookUsed = bookInUse(preset);

  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget || !isUnmodified(e)) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (compact) onEdit(preset.id);
      else onSelect(preset.id);
      return;
    }
    if (isRowMoveKey(e.key)) {
      e.preventDefault();
      onMove(preset.id, e.key);
    }
  };

  return (
    <div
      className={cx("presetRow", isSelected && "is-selected", isEditing && "is-editing")}
      role="row"
      aria-rowindex={rowIndex}
      aria-selected={isSelected}
      tabIndex={isTabStop ? 0 : -1}
      data-preset-id={preset.id}
      onClick={compact ? () => onEdit(preset.id) : undefined}
      onKeyDown={handleKeyDown}
      onFocus={(e) => {
        if (e.target === e.currentTarget) onFocusRow(preset.id);
      }}
    >
      <span className="presetRow__name" role="cell">
        <span className="presetRow__label">{title}</span>
        {isSelected && <span className="presetRow__now">使用中</span>}
        {!isPresetConfigured(preset) && (
          <span className="presetRow__needs">
            <AlertTriangle size={12} aria-hidden="true" />
            要設定
          </span>
        )}
      </span>

      <FileCell
        className="presetRow__file--engine"
        path={preset.enginePath}
        label={getBaseName(preset.enginePath)}
        none="未設定"
      />

      {!compact && (
        <>
          <FileCell
            className="presetList__wide"
            path={preset.evalFilePath}
            label={fileLabel(preset.evalFilePath)}
            none="なし"
          />
          <span
            className={cx("presetList__wide", !bookUsed && "presetRow__none")}
            role="cell"
            title={preset.bookFilePath ?? undefined}
          >
            {bookUsed ? "あり" : "なし"}
          </span>
          <NumberCell preset={preset} option={MULTIPV_OPTION} />
          <NumberCell className="presetList__wide" preset={preset} option="Threads" />
          <NumberCell className="presetList__wide" preset={preset} option="USI_Hash" />

          <span role="cell">
            {!isSelected && (
              <Button
                size="sm"
                className="presetRow__use"
                aria-label={`「${title}」を使う`}
                onClick={() => onSelect(preset.id)}
              >
                使う
              </Button>
            )}
          </span>
          <span role="cell">
            <Button
              size="sm"
              className="presetRow__edit"
              aria-label={`「${title}」を編集`}
              title="編集"
              disabled={!canChange}
              onClick={() => onEdit(preset.id)}
            >
              <Pencil size={14} aria-hidden="true" />
              <span className="presetRow__editText">編集</span>
            </Button>
          </span>
        </>
      )}
    </div>
  );
}

export default memo(PresetRow);
