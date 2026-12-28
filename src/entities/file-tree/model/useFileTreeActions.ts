import { useContext } from "react";
import { FileTreeActionsContext } from "@/entities/file-tree/model/context";

/** ファイルツリーの操作だけを返す。選択と開閉の状態が変わっても、再レンダーしない */
export function useFileTreeActions() {
  const ctx = useContext(FileTreeActionsContext);
  if (!ctx) throw new Error("useFileTreeActions must be used within FileTreeProvider");
  return ctx;
}
