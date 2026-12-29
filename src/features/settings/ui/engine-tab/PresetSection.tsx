import { useState } from "react";
import { Plus, RefreshCcw } from "lucide-react";

import { MULTIPV_OPTION, type PresetId, useEnginePresets } from "@/entities/engine-presets";
import { savedInt } from "@/features/settings/lib/presetOptionValues";
import { usePresetDeletion } from "@/features/settings/model/usePresetDeletion";
import EnginePresetEditDialogPanel from "@/features/settings/ui/engine-preset-dialog/EnginePresetEditDialogPanel";
import { PresetTable } from "@/features/settings/ui/engine-tab/PresetTable";
import SSection from "@/features/settings/ui/kit/SSection";
import { useScrollMore } from "@/shared/lib/useScrollMore";
import Button from "@/shared/ui/Button/Button";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import Spinner from "@/shared/ui/Spinner";

function deleteTitle(label: string): string {
  const name = label.trim();
  return name ? `「${name}」を削除しますか？` : "このプリセットを削除しますか？";
}

export function PresetSection() {
  const { state, reload, createPreset } = useEnginePresets();
  const { presets, writable } = state;
  const isLoading = state.status === "loading";
  const canDelete = writable && presets.length > 1;

  const [editingId, setEditingId] = useState<PresetId | null>(null);
  const deletion = usePresetDeletion(canDelete);
  const listRef = useScrollMore<HTMLDivElement>();

  const hasMany = presets.some((p) => (savedInt(p.options, MULTIPV_OPTION) ?? 1) >= 2);

  return (
    <>
      <SSection
        title="検討プリセット"
        count={presets.length}
        description="エンジンの起動設定・検討の基本設定をプリセットとして管理します。保存時に必要なら自動でエンジンが再起動されます。"
        actions={
          <>
            <Button
              size="sm"
              onClick={() => reload()}
              isLoading={isLoading && presets.length > 0}
              disabled={isLoading}
            >
              <RefreshCcw size={13} aria-hidden="true" />
              もう一度読み込む
            </Button>
            <Button
              tone="accent"
              size="sm"
              onClick={() => createPreset({ label: "新規プリセット" })}
              disabled={isLoading || !writable}
            >
              <Plus size={13} aria-hidden="true" />
              追加
            </Button>
          </>
        }
      >
        {state.status === "error" && (
          <p className="engineTab__error" role="alert">
            {state.error}
          </p>
        )}

        {isLoading && presets.length === 0 ? (
          <div className="engineTab__loading">
            <Spinner label="プリセットを読み込み中…" />
          </div>
        ) : (
          <div className="presetList" ref={listRef}>
            <PresetTable
              canChange={writable}
              canDelete={canDelete}
              onEdit={setEditingId}
              onDelete={deletion.ask}
            />
            {hasMany && (
              <p className="engineTab__note">
                候補手の数を増やすと 1手あたりの読みが浅くなります（研究向けの “幅 vs 深さ”
                トレードオフ）。
              </p>
            )}
          </div>
        )}
      </SSection>

      {deletion.pending && (
        <ConfirmDialog
          title={deleteTitle(deletion.pending.label)}
          subtitle="この操作は取り消せません。"
          isLoading={deletion.isDeleting}
          onConfirm={() => void deletion.confirm()}
          onCancel={deletion.cancel}
        />
      )}
      {editingId && (
        <EnginePresetEditDialogPanel presetId={editingId} onClose={() => setEditingId(null)} />
      )}
    </>
  );
}
