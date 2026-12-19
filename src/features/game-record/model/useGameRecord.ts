import { useContext } from "react";
import { GameRecordContext } from "@/features/game-record/model/context";

export const useGameRecord = () => {
  const context = useContext(GameRecordContext);
  if (!context) {
    throw new Error("useGameRecord must be used within GameRecordProvider");
  }
  return context;
};
