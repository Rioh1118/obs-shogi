import { useContext } from "react";
import { UpdaterContext } from "@/entities/updater/model/context";
import type { UpdaterContextType } from "@/entities/updater/model/types";

/**
 * アプリの更新の状態と操作を返す。
 *
 * @throws {Error} `UpdaterProvider` の外で呼び出した場合
 */
export function useUpdater(): UpdaterContextType {
  const ctx = useContext(UpdaterContext);
  if (!ctx) {
    throw new Error("useUpdater must be used within UpdaterProvider");
  }
  return ctx;
}
