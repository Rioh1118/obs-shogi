import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { initialState, reducer } from "@/entities/engine-presets/model/reducer";
import type {
  EnginePreset,
  EnginePresetsContextType,
  PresetId,
  SaveFailure,
} from "@/entities/engine-presets/model/types";
import { useAppConfig } from "@/entities/app-config";
import { loadPresets, savePresets } from "@/entities/engine-presets/api/presets";
import type { LoadedPresets } from "@/entities/engine-presets/api/presets";
import { asSaveFailure } from "@/entities/engine-presets/lib/saveFailure";
import {
  createDefaultPreset,
  genPresetId,
  normalizeLoadedPresets,
  normalizeOnePreset,
} from "@/entities/engine-presets/lib/normalize";
import { createDefinitionsSharer } from "@/entities/engine-presets/lib/shareDefinitions";
import { EnginePresetsContext } from "@/entities/engine-presets/model/context";
import { createSerialQueue } from "@/shared/lib/serialQueue";
import { runtimeConfigOf } from "@/entities/engine-presets/lib/runtimeConfig";
import type { EngineRuntimeConfig } from "@/entities/engine";

/**
 * プリセットの一覧と、選択しているプリセットを `useEnginePresets` に提供する。
 *
 * 設定の読み込みが完了した後に、プリセットのファイルを読み込む。書き込めるファイルに
 * プリセットがない場合は、既定のプリセットを1件作成して保存する。選択の変更は、設定の
 * `last_preset_id` に保存する。
 */
export function EnginePresetsProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);

  const { config, isLoading: appConfigLoading, setLastPresetId } = useAppConfig();

  const initializedRef = useRef(false);

  const selectedPreset = useMemo(() => {
    if (!state.selectedPresetId) return null;
    return state.presets.find((p) => p.id === state.selectedPresetId) ?? null;
  }, [state.presets, state.selectedPresetId]);

  const revisionRef = useRef<string | null>(null);
  const writableRef = useRef(false);
  const presetsRef = useRef<EnginePreset[]>([]);
  const [enqueue] = useState(createSerialQueue);
  const [shareDefinitions] = useState(createDefinitionsSharer);
  const selectedIdRef = useRef<PresetId | null>(null);
  useEffect(() => {
    selectedIdRef.current = state.selectedPresetId;
  }, [state.selectedPresetId]);

  const write = useCallback(async (presets: EnginePreset[]): Promise<SaveFailure | null> => {
    if (!writableRef.current) {
      return { kind: "readOnly", message: "the presets file is read-only" };
    }
    try {
      revisionRef.current = await savePresets(presets, revisionRef.current);
      return null;
    } catch (e) {
      const failure = asSaveFailure(e);
      console.error("[presets] 保存に失敗した", failure.kind, failure.message);
      return failure;
    }
  }, []);

  const mutate = useCallback(
    (build: (current: EnginePreset[]) => EnginePreset[] | null) =>
      enqueue(async (): Promise<EnginePreset[] | null> => {
        const next = build(presetsRef.current);
        if (!next) return null;
        const failure = await write(next);
        if (failure) {
          dispatch({ type: "save_failed", payload: failure });
          return null;
        }
        presetsRef.current = next;
        dispatch({ type: "set_presets", payload: next });
        return next;
      }),
    [enqueue, write],
  );

  const adopt = useCallback(
    (
      loaded: LoadedPresets,
      loadedPresets: EnginePreset[],
      selectedPresetId: PresetId | null,
      saveFailure: SaveFailure | null,
    ) => {
      const presets = shareDefinitions(loadedPresets);
      revisionRef.current = loaded.revision;
      writableRef.current = loaded.writable;
      presetsRef.current = presets;
      dispatch({
        type: "loaded",
        payload: {
          presets,
          selectedPresetId,
          writable: loaded.writable,
          unreadableCount: loaded.unreadableCount,
          loadNotice: loaded.loadNotice,
          saveFailure,
        },
      });
    },
    [shareDefinitions],
  );

  const runtimeConfig = useMemo<EngineRuntimeConfig | null>(
    () => (selectedPreset ? runtimeConfigOf(selectedPreset) : null),
    [selectedPreset],
  );

  const saveSelection = useCallback(
    async (id: PresetId | null) => {
      const saved = await setLastPresetId(id);
      if (saved.success) dispatch({ type: "selection_saved" });
      else dispatch({ type: "selection_save_failed", payload: { reason: saved.error } });
    },
    [setLastPresetId],
  );

  const chooseInitialSelectedId = useCallback(
    (presets: EnginePreset[]): PresetId | null => {
      const preferred = config?.last_preset_id ?? null;
      const exists = preferred && presets.some((p) => p.id === preferred);
      if (exists) return preferred!;
      return presets[0]?.id ?? null;
    },
    [config?.last_preset_id],
  );

  const earlyLoadRef = useRef<Promise<LoadedPresets> | null>(null);
  const earlyLoadStartedRef = useRef(false);
  useEffect(() => {
    if (earlyLoadStartedRef.current) return;
    earlyLoadStartedRef.current = true;
    const loading = loadPresets();
    loading.catch(() => {});
    earlyLoadRef.current = loading;
  }, []);

  useEffect(() => {
    if (initializedRef.current) return;
    if (appConfigLoading) return;
    initializedRef.current = true;

    void enqueue(async () => {
      dispatch({ type: "loading" });
      try {
        const loading = earlyLoadRef.current ?? loadPresets();
        earlyLoadRef.current = null;
        const loaded = await loading;
        revisionRef.current = loaded.revision;
        writableRef.current = loaded.writable;
        let presets = normalizeLoadedPresets(loaded.presets);

        let saveFailure: SaveFailure | null = null;
        if (presets.length === 0 && loaded.writable) {
          const p = createDefaultPreset();
          saveFailure = await write([p]);
          if (!saveFailure) presets = [p];
        }

        const selectedId = chooseInitialSelectedId(presets);
        adopt({ ...loaded, revision: revisionRef.current }, presets, selectedId, saveFailure);

        if ((config?.last_preset_id ?? null) !== selectedId) {
          await saveSelection(selectedId);
        }
      } catch (e) {
        dispatch({
          type: "error",
          payload: `presets の読み込みに失敗しました: ${String(e)}`,
        });
      }
    });
  }, [
    adopt,
    appConfigLoading,
    chooseInitialSelectedId,
    config?.last_preset_id,
    enqueue,
    saveSelection,
    write,
  ]);

  const reload = useCallback(
    () =>
      enqueue(async () => {
        dispatch({ type: "loading" });
        try {
          const loaded = await loadPresets();
          const presets = normalizeLoadedPresets(loaded.presets);

          const cur = selectedIdRef.current;
          const stillExists = cur && presets.some((p) => p.id === cur);
          const nextSelected = stillExists ? cur : (presets[0]?.id ?? null);

          adopt(loaded, presets, nextSelected, null);
          await saveSelection(nextSelected);
        } catch (e) {
          dispatch({
            type: "error",
            payload: `presets の再読み込みに失敗しました: ${String(e)}`,
          });
        }
      }),
    [adopt, enqueue, saveSelection],
  );

  const selectPreset = useCallback(
    async (id: PresetId | null) => {
      dispatch({ type: "set_selected", payload: id });
      await saveSelection(id);
    },
    [saveSelection],
  );

  const createPreset = useCallback(
    async (partial: Partial<EnginePreset> = {}) => {
      const p = createDefaultPreset({ label: "New Preset", ...partial });
      const next = await mutate((current) => [...current, p]);
      if (!next) return null;
      return p;
    },
    [mutate],
  );

  const duplicatePreset = useCallback(
    async (id: PresetId) => {
      let made: EnginePreset | null = null;
      const next = await mutate((current) => {
        const src = current.find((p) => p.id === id);
        if (!src) return null;
        made = normalizeOnePreset({
          ...structuredClone(src),
          id: genPresetId(),
          label: `${src.label} (copy)`,
        });
        return [...current, made];
      });
      if (!next || !made) return null;
      const copy: EnginePreset = made;
      await selectPreset(copy.id);
      return copy;
    },
    [mutate, selectPreset],
  );

  const updatePreset = useCallback(
    async (id: PresetId, patch: Partial<EnginePreset>) => {
      const next = await mutate((current) =>
        current.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      );
      if (!next) return false;
      return true;
    },
    [mutate],
  );

  const deletePreset = useCallback(
    async (id: PresetId) => {
      const next = await mutate((current) => current.filter((p) => p.id !== id));
      if (!next) return false;

      if (selectedIdRef.current === id) {
        const fallback = next[0]?.id ?? null;
        await selectPreset(fallback);
      }
      return true;
    },
    [mutate, selectPreset],
  );

  const value: EnginePresetsContextType = useMemo(
    () => ({
      state,
      selectedPreset,
      runtimeConfig,
      reload,
      selectPreset,
      createPreset,
      duplicatePreset,
      updatePreset,
      deletePreset,
    }),
    [
      runtimeConfig,
      state,
      selectedPreset,
      reload,
      selectPreset,
      createPreset,
      duplicatePreset,
      updatePreset,
      deletePreset,
    ],
  );

  return <EnginePresetsContext.Provider value={value}>{children}</EnginePresetsContext.Provider>;
}
