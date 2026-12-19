import { createContext } from "react";
import type { AppConfigContextType } from "@/entities/app-config/model/types";

export const AppConfigContext = createContext<AppConfigContextType | undefined>(undefined);
