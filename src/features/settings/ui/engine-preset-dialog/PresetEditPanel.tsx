import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Copy, Trash2, X } from "lucide-react";

import { type PresetId, useEnginePresets } from "@/entities/engine-presets";
import type { ScanFailure, ScanFailureKind } from "@/features/settings/lib/engineRootScan";
import { evalOptionsFor } from "@/features/settings/lib/evalOptions";
import { multiPvMax } from "@/features/settings/lib/presetOptionValues";
import { useSettingsLeave, useUnsavedPreset } from "@/features/settings/model/settingsLeave";
import { useEngineFilesIndex } from "@/features/settings/model/useEngineFilesIndex";
import { usePresetDeletion } from "@/features/settings/model/usePresetDeletion";
import { usePresetDialog } from "@/features/settings/model/usePresetDialog";
import { SField, SInput } from "@/features/settings/ui/kit";
import AnalysisSection from "@/features/settings/ui/engine-preset-dialog/sections/AnalysisSection";
import EngineSettingsSection from "@/features/settings/ui/engine-preset-dialog/sections/EngineSettingsSection";
import UsedFilesSection from "@/features/settings/ui/engine-preset-dialog/sections/UsedFilesSection";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import Button from "@/shared/ui/Button/Button";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import IconButton from "@/shared/ui/IconButton";
import "@/features/settings/ui/engine-preset-dialog/PresetEditPanel.scss";

type Props = {
  presetId: PresetId;
  /** 別のプリセットの編集に移動する */
  onEdit: (id: PresetId) => void;
  onClose: () => void;
};

const SCAN_FAILURE_TEXT: Record<ScanFailureKind, (reason: string) => string> = {
  read: (reason) =>
    `エンジンのフォルダを読み込めませんでした。フォルダがあるか（外付けならつながっているか）を確認して、「もう一度読み込む」を押してください（${reason}）`,
  select: (reason) =>
    `エンジンのフォルダを選択できませんでした。もう一度選択してください（${reason}）`,
  create: (reason) =>
    `engines/ を作成できませんでした。「もう一度読み込む」でフォルダの状態を読み直してから、もう一度作成してください（${reason}）`,
};

function scanFailureText({ kind, reason }: ScanFailure): string {
  return SCAN_FAILURE_TEXT[kind](reason);
}

function deleteTitle(label: string): string {
  const name = label.trim();
  return name ? `「${name}」を削除しますか？` : "このプリセットを削除しますか？";
}

/** プリセットの編集のパネル。保存しても閉じない。保存していない変更がある場合は、確認の後に閉じる。 */
export function PresetEditPanel({ presetId, onEdit, onClose }: Props) {
  const { state, duplicatePreset } = useEnginePresets();
  const library = useEngineFilesIndex();
  const dialog = usePresetDialog({ presetId, index: library.index, onClose });
  const { draft, errors, probing, touched } = dialog;
  const [saved, setSaved] = useState(false);
  const leave = useSettingsLeave();
  const deletion = usePresetDeletion(state.writable && state.presets.length > 1);
  const preset = state.presets.find((p) => p.id === presetId);

  useUnsavedPreset(touched ? (preset?.label ?? null) : null);

  const nameRef = useRef<HTMLInputElement>(null);
  const isReady = draft !== null;
  useEffect(() => {
    if (isReady) nameRef.current?.focus();
  }, [isReady]);

  if (!draft || !preset) return null;

  const title = draft.label.trim() || "プリセット編集";
  const close = () => leave(onClose);
  const duplicate = () =>
    leave(() => {
      dialog.reset();
      void duplicatePreset(presetId).then((copy) => copy && onEdit(copy.id));
    });
  const save = async () => setSaved(await dialog.save());

  const closeOnEscape = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented || !isUnmodified(e)) return;
    if (isImeComposing(e.nativeEvent)) return;
    e.preventDefault();
    close();
  };

  return (
    <>
      <section className="presetDialog" aria-label={`${title}の編集`} onKeyDown={closeOnEscape}>
        <header className="presetDialog__head">
          <h3 className="presetDialog__title" title={title}>
            {title}
          </h3>
          <Button size="sm" disabled={!state.writable} onClick={duplicate}>
            <Copy size={14} aria-hidden="true" />
            複製
          </Button>
          <Button
            size="sm"
            disabled={!state.writable || state.presets.length <= 1}
            onClick={() => deletion.ask(preset)}
          >
            <Trash2 size={14} aria-hidden="true" />
            削除
          </Button>
          <IconButton ariaLabel="編集を閉じる" title="閉じる" onClick={close}>
            <X size={16} />
          </IconButton>
        </header>

        <div className="presetDialog__body">
          <SField label="名前" error={errors.label} inline>
            <SInput
              ref={nameRef}
              value={draft.label}
              aria-label="プリセットの名前"
              placeholder="例: 研究用 / 速い検討 / 定跡整備"
              onChange={(e) => dialog.setLabel(e.target.value)}
              invalid={!!errors.label}
            />
          </SField>

          {library.scan.status === "error" && (
            <div className="presetDialog__hintWarn">{scanFailureText(library.scan.failure)}</div>
          )}

          <UsedFilesSection
            draft={draft}
            enginePathError={errors.enginePath}
            library={library}
            onEngineChosen={dialog.chooseEngine}
            onEvalChosen={dialog.chooseEval}
            onBookChosen={dialog.chooseBook}
            onRetry={dialog.retryProbe}
            onStop={dialog.stopProbe}
            probing={probing}
            probeFailure={dialog.probeFailure}
          />

          <AnalysisSection
            draft={draft}
            setAnalysis={dialog.setAnalysis}
            setOption={dialog.setOption}
            multiPvMax={multiPvMax(draft)}
          />

          <EngineSettingsSection
            draft={draft}
            setOption={dialog.setOption}
            clearOptions={dialog.clearOptions}
            probing={probing}
            fitNote={dialog.fitNote}
            fixed={evalOptionsFor(library.index?.profiles ?? [], draft.evalFilePath)}
          />
        </div>

        <footer className="presetDialog__foot">
          <p className="presetDialog__status" role="status">
            {touched ? "保存していない変更があります" : saved ? "保存しました" : ""}
          </p>
          <Button disabled={!touched} onClick={dialog.reset}>
            変更を元に戻す
          </Button>
          <Button
            tone="primary"
            onClick={() => void save()}
            disabled={probing}
            busy={dialog.isSaving}
          >
            保存
          </Button>
        </footer>
      </section>

      {deletion.pending && (
        <ConfirmDialog
          title={deleteTitle(deletion.pending.label)}
          subtitle="プリセットを削除します。元に戻せません。"
          isLoading={deletion.isDeleting}
          onConfirm={() => void deletion.confirm()}
          onCancel={deletion.cancel}
        />
      )}
    </>
  );
}
