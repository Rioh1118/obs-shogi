import { createContext } from "react";
import type { GameRecordContextValue } from "./types";

export const GameRecordContext = createContext<GameRecordContextValue | null>(null);
