// 公開はモジュールの単位で決める。載せたモジュールの名前は、テストが読むものも barrel を通す
// （`src/__tests__/sliceBarrels.test.ts` が深い import を止める）。`model/reducer` はテストの初期値にしか使わないので公開しない
export { EnginePresetsProvider } from "@/entities/engine-presets/model/provider";
export { useEnginePresets } from "@/entities/engine-presets/model/useEnginePresets";
export { bookInUse, isPresetConfigured } from "@/entities/engine-presets/model/types";
export type {
  AnalysisDefaults,
  EnginePreset,
  EnginePresetsContextType,
  EnginePresetsState,
  PresetId,
  PresetsLoadNotice,
  SaveFailure,
  UsiOptionMap,
} from "@/entities/engine-presets/model/types";
export { runtimeConfigOf } from "@/entities/engine-presets/lib/runtimeConfig";
export {
  MULTIPV_MAX,
  MULTIPV_MIN,
  MULTIPV_OPTION,
  QUICK_MULTIPV,
} from "@/entities/engine-presets/model/multiPv";
export { fitSpin, fitValues, parseSpinValue } from "@/entities/engine-presets/lib/fitValues";
export type {
  ClampedValue,
  DroppedValue,
  FittedValues,
} from "@/entities/engine-presets/lib/fitValues";
export {
  hasCurrentDefinitions,
  probePathOf,
  storedDefinitions,
  withDefinitions,
} from "@/entities/engine-presets/lib/withDefinitions";
