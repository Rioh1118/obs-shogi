import { createContext } from "react";
import type { MateSearchContextType } from "@/entities/mate-search/model/types";

export const MateSearchContext = createContext<MateSearchContextType | null>(null);
