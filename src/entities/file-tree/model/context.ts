import { createContext } from "react";
import type { FileTreeActions, FileTreeContextType } from "@/entities/file-tree/model/types";

export const FileTreeContext = createContext<FileTreeContextType | undefined>(undefined);

export const FileTreeActionsContext = createContext<FileTreeActions | undefined>(undefined);
