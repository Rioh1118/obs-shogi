import { useContext } from "react";
import { FileTreeContext } from "@/entities/file-tree/model/context";

export function useFileTree() {
  const ctx = useContext(FileTreeContext);
  if (!ctx) throw new Error("useFileTree must be used within FileTreeProvider");
  return ctx;
}
