export type {
  AppConfig,
  DisplayConfigPatch,
  MateSearchConfigPatch,
} from "@/entities/app-config/model/types";
export { AppConfigProvider } from "@/entities/app-config/model/provider";
export { useAppConfig } from "@/entities/app-config/model/useAppConfig";

export {
  readRecentSaveDirs,
  readRememberedSaveDir,
  rememberSaveDir,
} from "@/entities/app-config/lib/saveDirs";
