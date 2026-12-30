import { useAppConfig } from "@/entities/app-config/model/useAppConfig";
import {
  resolveWorkspaceLayout,
  type WorkspaceLayout,
} from "@/entities/app-config/model/workspaceLayout";

/** 利用者が設定で選択した、作業画面の配置を返す。 */
export function useWorkspaceLayout(): WorkspaceLayout {
  return resolveWorkspaceLayout(useAppConfig().config?.workspace_layout);
}
