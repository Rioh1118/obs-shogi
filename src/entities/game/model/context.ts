import { createContext } from "react";
import type { GameContextType, GamePosition } from "@/entities/game/model/types";

export const GameContext = createContext<GameContextType | null>(null);

export const LoadedKifuPathContext = createContext<string | null | undefined>(undefined);

export const GamePositionContext = createContext<GamePosition | null>(null);
