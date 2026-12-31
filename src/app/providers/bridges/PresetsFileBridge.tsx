import { useEffect, useMemo } from "react";
import { useEnginePresets } from "@/entities/engine-presets";
import type { NotifyAction } from "@/shared/lib/notification/types";
import {
  PRESETS_LOAD_FAILED,
  PRESETS_SAVE_NOTICES,
  presetSelectionNotSavedNotice,
  presetsLoadNoticeView,
  presetsUnreadableNotice,
  type PresetsFileNoticeView,
  type PresetsNoticeAction,
} from "@/app/providers/bridges/presetsFileNotice";
import { useEngineSettingsAction } from "@/app/providers/bridges/useEngineSettingsAction";
import { useLatestCallback } from "@/app/providers/bridges/useLatestCallback";
import { useStandingNotice, type StandingNotice } from "@/app/providers/bridges/useStandingNotice";

function useNoticeActions(): Record<PresetsNoticeAction, NotifyAction> {
  const { state, reload, selectPreset } = useEnginePresets();
  const readAgain = useLatestCallback(reload);
  const saveSelectionAgain = useLatestCallback(() => selectPreset(state.selectedPresetId));
  const settings = useEngineSettingsAction();

  return useMemo(
    () => ({
      reload: { label: "もう一度読み込む", run: () => readAgain() },
      settings,
      saveSelection: { label: "もう一度保存", run: () => saveSelectionAgain() },
    }),
    [readAgain, settings, saveSelectionAgain],
  );
}

function useNoticeOf(view: PresetsFileNoticeView | null): StandingNotice | null {
  const actions = useNoticeActions();

  return useMemo(() => {
    if (!view) return null;
    const { tier, title, body } = view;
    if (view.presentation === "toast")
      return { tier, presentation: "toast", autoDismiss: true, title, body };
    return { tier, presentation: "banner", title, body, actions: [actions[view.action]] };
  }, [view, actions]);
}

export function PresetsFileBridge() {
  const { state } = useEnginePresets();
  const { loadNotice, loadSeq, unreadableCount, saveFailure, selectionSaveFailure, status } = state;

  const loadView = useMemo(
    () => (loadNotice ? presetsLoadNoticeView(loadNotice) : null),
    [loadNotice],
  );
  const loadFailedView = status === "error" ? PRESETS_LOAD_FAILED : null;
  const unreadable = useMemo(() => presetsUnreadableNotice(unreadableCount), [unreadableCount]);
  const saveView = saveFailure ? PRESETS_SAVE_NOTICES[saveFailure.kind] : null;
  const selectionView = useMemo(
    () =>
      selectionSaveFailure ? presetSelectionNotSavedNotice(selectionSaveFailure.reason) : null,
    [selectionSaveFailure],
  );

  useStandingNotice("presets-load-notice", useNoticeOf(loadView), loadSeq);
  useStandingNotice("presets-load-failure", useNoticeOf(loadFailedView));
  useStandingNotice("presets-unreadable", unreadable, loadSeq);
  useStandingNotice("presets-save-failure", useNoticeOf(saveView), saveFailure);
  useStandingNotice("preset-selection-save-failure", useNoticeOf(selectionView));

  useEffect(() => {
    if (loadNotice) console.warn("[presets] 読み込みで起きたこと", loadNotice);
  }, [loadNotice, loadSeq]);

  return null;
}
