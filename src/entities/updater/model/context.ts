import { createContext } from "react";
import type { UpdaterContextType } from "@/entities/updater/model/types";

export const UpdaterContext = createContext<UpdaterContextType | undefined>(undefined);
