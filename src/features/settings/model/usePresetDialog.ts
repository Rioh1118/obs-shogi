import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { asStartFailure, probeEngine } from "@/entities/engine";
import type { EngineFilesIndex } from "@/shared/api/wire.gen";
import {
  type AnalysisDefaults,
  type PresetId,
  probePathOf,
  useEnginePresets,
} from "@/entities/engine-presets";
import { autofillPreset } from "@/features/settings/lib/autofillPreset";
import {
  presetFieldErrors,
  presetPatchOf,
  type PresetFieldErrors,
} from "@/features/settings/lib/presetPatch";
import {
  initialPresetDialogState,
  presetDialogReducer,
} from "@/features/settings/model/presetDialogReducer";
import { useUnsavedInput } from "@/shared/lib/pendingWork";

type Params = {
  presetId: PresetId;
  index: EngineFilesIndex | null;
  onClose: () => void;
};

/**
 * プリセットの編集の状態と操作を返す。
 *
 * エンジンを選択した時点と、ダイアログを開いた時点で、エンジンの情報を読み込む。`draft` は、プリセットを読み込んでいない間は `null` である。
 * `save` は、保存に成功したかどうかを返す。必須の項目が空の場合は `errors` を設定して、保存しない。保存中は、次の保存を開始しない。`onClose` は、プリセットが存在しなくなった場合に呼び出す。
 */
export function usePresetDialog({ presetId, index, onClose }: Params) {
  const { state, updatePreset } = useEnginePresets();
  const preset = state.presets.find((p) => p.id === presetId) ?? null;

  const [dialog, dispatch] = useReducer(presetDialogReducer, initialPresetDialogState);
  const { draft } = dialog;
  const [errors, setErrors] = useState<PresetFieldErrors>({});
  const [isSaving, setIsSaving] = useState(false);

  const openedProbeRef = useRef(false);
  const autofilledRef = useRef(false);

  const runProbe = useCallback((rawPath: string) => {
    const enginePath = probePathOf(rawPath);
    if (!enginePath) return;
    openedProbeRef.current = true;
    const { token, outcome } = probeEngine(enginePath);
    dispatch({ type: "probeStarted", token, enginePath });
    outcome.then(
      (result) =>
        dispatch({
          type: "probeSucceeded",
          token,
          outcome: result,
          probedAt: new Date().toISOString(),
        }),
      (e: unknown) => {
        const failure = asStartFailure(e);
        console.warn("[PresetEditPanel] probe failed:", failure.message);
        dispatch({
          type: "probeFailed",
          token,
          failure: { kind: failure.kind, message: failure.message },
        });
      },
    );
  }, []);

  const setLabel = (label: string) => {
    dispatch({ type: "edited", update: (cur) => ({ ...cur, label }) });
    setErrors((es) => ({ ...es, label: undefined }));
  };

  const chooseEngine = (enginePath: string) => {
    dispatch({
      type: "edited",
      update: (cur) => ({ ...cur, enginePath, engineName: null, engineAuthor: null }),
    });
    setErrors((es) => ({ ...es, enginePath: undefined }));
    runProbe(enginePath);
  };

  const chooseEval = (path: string, folder: string | null) =>
    dispatch({
      type: "edited",
      update: (cur) => ({
        ...cur,
        evalFilePath: path,
        profileName: path === "" ? "" : (folder ?? cur.profileName),
      }),
    });

  const chooseBook = (path: string | null) =>
    dispatch({
      type: "edited",
      update: (cur) => ({ ...cur, bookEnabled: path != null, bookFilePath: path }),
    });

  const setAnalysis = (patch: Partial<AnalysisDefaults>) =>
    dispatch({
      type: "edited",
      update: (cur) => ({
        ...cur,
        analysis: { ...(cur.analysis ?? { mateSearch: false }), ...patch },
      }),
    });

  const setOption = (name: string, value: string | null) =>
    dispatch({ type: "optionSet", name, value });

  const clearOptions = (names: string[]) => dispatch({ type: "optionsCleared", names });

  const retryProbe = () => {
    if (draft) runProbe(draft.enginePath);
  };

  const stopProbe = () => dispatch({ type: "probeAbandoned" });

  const reset = () => {
    if (!preset) return;
    dispatch({ type: "opened", preset: structuredClone(preset) });
    setErrors({});
  };

  const save = async (): Promise<boolean> => {
    if (!draft || isSaving) return false;
    const fieldErrors = presetFieldErrors(draft);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return false;
    }
    dispatch({ type: "saveStarted" });
    setIsSaving(true);
    const isSaved = await updatePreset(presetId, presetPatchOf(draft)).finally(() =>
      setIsSaving(false),
    );
    if (!isSaved) dispatch({ type: "saveFailed" });
    return isSaved;
  };

  useEffect(() => {
    if (!preset) onClose();
  }, [preset, onClose]);

  useEffect(() => {
    if (!preset) return;
    dispatch({ type: "replaced", preset: structuredClone(preset) });
    setErrors({});
  }, [preset]);

  useEffect(() => {
    if (!draft || !index || autofilledRef.current) return;
    autofilledRef.current = true;
    if (draft.enginePath.trim()) return;
    dispatch({ type: "autofilled", update: (cur) => autofillPreset(cur, index) });
  }, [draft, index]);

  useEffect(() => {
    if (openedProbeRef.current || !draft?.enginePath) return;
    runProbe(draft.enginePath);
  }, [draft?.enginePath, runProbe]);

  useUnsavedInput(preset && dialog.touched ? `プリセット「${preset.label}」の変更` : null);

  return {
    draft: preset ? draft : null,
    errors,
    touched: dialog.touched,
    isSaving,
    probing: dialog.probe !== null,
    probeFailure: dialog.probeFailure,
    fitNote: dialog.fitNote,
    setLabel,
    chooseEngine,
    chooseEval,
    chooseBook,
    setAnalysis,
    setOption,
    clearOptions,
    retryProbe,
    stopProbe,
    reset,
    save,
  };
}
