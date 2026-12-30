export type {
  AppConfig,
  AppConfigFailure,
  DisplayConfigPatch,
  MateSearchConfigPatch,
} from "@/entities/app-config/model/types";
export { AppConfigProvider } from "@/entities/app-config/model/provider";
export { useAppConfig } from "@/entities/app-config/model/useAppConfig";
export { useWorkspaceLayout } from "@/entities/app-config/model/useWorkspaceLayout";
export {
  resolveWorkspaceLayout,
  WORKSPACE_LAYOUTS,
  type WorkspaceLayout,
} from "@/entities/app-config/model/workspaceLayout";

export {
  readRecentSaveDirs,
  readRememberedSaveDir,
  rememberSaveDir,
} from "@/entities/app-config/lib/saveDirs";
