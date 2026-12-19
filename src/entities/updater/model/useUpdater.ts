import { useContext } from "react";
import { UpdaterContext } from "@/entities/updater/model/context";
import type { UpdaterContextType } from "@/entities/updater/model/types";

export function useUpdater(): UpdaterContextType {
  const ctx = useContext(UpdaterContext);
  if (!ctx) {
    throw new Error("useUpdater must be used within UpdaterProvider");
  }
  return ctx;
}
