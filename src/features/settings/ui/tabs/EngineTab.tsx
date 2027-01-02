import { useCallback, useEffect, useRef, useState } from "react";

import { type PresetId, useEnginePresets } from "@/entities/engine-presets";
import { cx } from "@/features/settings/lib/cx";
import { useSettingsLeave } from "@/features/settings/model/settingsLeave";
import { useEngineFolder } from "@/features/settings/model/useEngineFolder";
import { EngineFolderSection } from "@/features/settings/ui/engine-files-tab/EngineFolderSection";
import { FolderNextStep } from "@/features/settings/ui/engine-files-tab/FolderNextStep";
import { FolderStart } from "@/features/settings/ui/engine-files-tab/FolderStart";
import { PresetEditPanel } from "@/features/settings/ui/engine-preset-dialog/PresetEditPanel";
import MateSearchSection from "@/features/settings/ui/engine-tab/MateSearchSection";
import { PresetSection } from "@/features/settings/ui/engine-tab/PresetSection";
import { useScrollMore } from "@/shared/lib/useScrollMore";
import "@/features/settings/ui/tabs/EngineTab.scss";

/** エンジンのタブ。プリセットを編集している間は、右の列を編集のパネルに置き換える。 */
export default function EngineTab() {
  const { state } = useEnginePresets();
  const folder = useEngineFolder();
  const leave = useSettingsLeave();
  const [editingId, setEditingId] = useState<PresetId | null>(null);

  const edit = useCallback(
    (id: PresetId) => {
      if (id !== editingId) leave(() => setEditingId(id));
    },
    [editingId, leave],
  );
  const closeEditor = useCallback(() => setEditingId(null), []);

  const mainRef = useScrollMore<HTMLDivElement>();
  const sideRef = useScrollMore<HTMLDivElement>();
  const tabRef = useRef<HTMLDivElement>(null);
  const lastEditedRef = useRef<PresetId | null>(null);
  useEffect(() => {
    if (editingId !== null) {
      lastEditedRef.current = editingId;
      return;
    }
    if (lastEditedRef.current === null) return;
    const rows = tabRef.current?.querySelectorAll<HTMLElement>("[data-preset-id]") ?? [];
    [...rows].find((row) => row.dataset.presetId === lastEditedRef.current)?.focus();
    lastEditedRef.current = null;
  }, [editingId]);

  const needsFolder = folder.configLoaded && !folder.hasRoot && !folder.next?.failure;

  const shownNext = needsFolder ? null : folder.next;

  return (
    <div className={cx("engineTab", editingId !== null && "engineTab--editing")} ref={tabRef}>
      <div className="engineTab__main" ref={mainRef}>
        {needsFolder && <FolderStart onSelect={() => folder.run("selectRoot")} />}
        <FolderNextStep next={shownNext} warnings={folder.warnings} run={folder.run} />
        {(!needsFolder || state.presets.length > 0) && (
          <PresetSection editingId={editingId} onEdit={edit} onAdded={setEditingId} />
        )}
      </div>

      {editingId !== null ? (
        <PresetEditPanel key={editingId} presetId={editingId} onEdit={edit} onClose={closeEditor} />
      ) : (
        <div className="engineTab__side" ref={sideRef}>
          <MateSearchSection presets={state.presets} />
          {!needsFolder && <EngineFolderSection folder={folder} />}
        </div>
      )}
    </div>
  );
}
