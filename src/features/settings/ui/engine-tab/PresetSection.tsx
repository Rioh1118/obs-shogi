import { Plus, RefreshCcw } from "lucide-react";

import { type PresetId, useEnginePresets } from "@/entities/engine-presets";
import { cx } from "@/features/settings/lib/cx";
import { useSettingsLeave } from "@/features/settings/model/settingsLeave";
import { PresetTable } from "@/features/settings/ui/engine-tab/PresetTable";
import SSection from "@/features/settings/ui/kit/SSection";
import { useScrollMore } from "@/shared/lib/useScrollMore";
import Button from "@/shared/ui/Button/Button";
import Spinner from "@/shared/ui/Spinner";

type Props = {
  /** 編集しているプリセット。編集していない場合は `null` */
  editingId: PresetId | null;
  onEdit: (id: PresetId) => void;
  /** 追加したプリセットの編集を開く。保存していない変更の確認は、追加する前に完了している */
  onAdded: (id: PresetId) => void;
};

export function PresetSection({ editingId, onEdit, onAdded }: Props) {
  const { state, reload, createPreset } = useEnginePresets();
  const { presets, writable } = state;
  const isLoading = state.status === "loading";
  const isEditing = editingId !== null;
  const listRef = useScrollMore<HTMLDivElement>();
  const leave = useSettingsLeave();

  const add = async () => {
    const created = await createPreset({ label: "新規プリセット" });
    if (created) onAdded(created.id);
  };

  return (
    <SSection
      title="検討プリセット"
      count={`${presets.length}件`}
      actions={
        <>
          {!isEditing && (
            <Button
              size="sm"
              className="presetList__reload"
              onClick={() => reload()}
              isLoading={isLoading && presets.length > 0}
              disabled={isLoading}
            >
              <RefreshCcw size={14} aria-hidden="true" />
              もう一度読み込む
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => leave(() => void add())}
            disabled={isLoading || !writable}
          >
            <Plus size={14} aria-hidden="true" />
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
        <div className={cx("presetList", isEditing && "presetList--compact")} ref={listRef}>
          <PresetTable canChange={writable} editingId={editingId} onEdit={onEdit} />
          {presets.length === 1 && !isEditing && (
            <p className="engineTab__note">
              別の評価関数や、候補手の数を試す場合は、プリセットを追加します。
            </p>
          )}
        </div>
      )}
    </SSection>
  );
}
