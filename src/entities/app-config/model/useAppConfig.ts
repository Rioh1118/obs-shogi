import { useContext } from "react";
import { AppConfigContext } from "@/entities/app-config/model/context";
import type { AppConfigContextType } from "@/entities/app-config/model/types";

export function useAppConfig(): AppConfigContextType {
  const context = useContext(AppConfigContext);
  if (!context) throw new Error("useAppConfig must be used within AppConfigProvider");
  return context;
}
