import { useContext } from "react";
import { FileTreeActionsContext } from "./context";

/** ツリーの操作の関数（`FileTreeActions`）だけを読む */
export function useFileTreeActions() {
  const ctx = useContext(FileTreeActionsContext);
  if (!ctx) throw new Error("useFileTreeActions must be used within FileTreeProvider");
  return ctx;
}
