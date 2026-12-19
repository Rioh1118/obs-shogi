import { useContext } from "react";
import { GameSessionContext } from "@/entities/game-session/model/context";

export const useGameSession = () => {
  const context = useContext(GameSessionContext);
  if (!context) {
    throw new Error("useGameSession must be used within GameSessionProvider");
  }
  return context;
};
