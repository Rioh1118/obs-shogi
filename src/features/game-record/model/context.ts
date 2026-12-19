import { createContext } from "react";
import type { GameRecordContextValue } from "@/features/game-record/model/types";

export const GameRecordContext = createContext<GameRecordContextValue | null>(null);
