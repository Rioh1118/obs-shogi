import { useContext } from "react";
import { AppConfigContext } from "@/entities/app-config/model/context";
import type { AppConfigContextType } from "@/entities/app-config/model/types";

export function useAppConfig(): AppConfigContextType {
  const ctx = useContext(AppConfigContext);
  if (!ctx) {
    throw new Error("useAppConfig must be used within AppConfigProvider");
  }
  return ctx;
}
