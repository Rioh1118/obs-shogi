import type { ReactNode } from "react";
import { Navigate } from "react-router";
import { useAppConfig } from "@/entities/app-config";
import BootSplash from "@/widgets/boot-splash/ui/BootSplash";

/** ワークスペースのパスがない場合と、設定の読み込みに失敗した場合は、`/` に移動する。 */
export function RequireRootDir({ children }: { children: ReactNode }) {
  const { config, isLoading, error } = useAppConfig();

  if (isLoading && !config) return <BootSplash />;

  if (error) return <Navigate to="/" replace />;
  if (!config?.root_dir) return <Navigate to="/" replace />;

  return children;
}
