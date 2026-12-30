import { createContext } from "react";

import type { PositionSearchContextType } from "@/entities/search/model/types";

export const PositionSearchContext = createContext<PositionSearchContextType | null>(null);
