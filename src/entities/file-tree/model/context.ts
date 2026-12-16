import { createContext } from "react";
import type { FileTreeActions, FileTreeContextType } from "./types";

export const FileTreeContext = createContext<FileTreeContextType | undefined>(undefined);

export const FileTreeActionsContext = createContext<FileTreeActions | undefined>(undefined);
