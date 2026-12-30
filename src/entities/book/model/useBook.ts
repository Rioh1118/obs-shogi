import { useContext } from "react";

import { BookContext } from "@/entities/book/model/context";
import type { BookContextType } from "@/entities/book/model/types";

export function useBook(): BookContextType {
  const context = useContext(BookContext);
  if (!context) {
    throw new Error("useBook must be used within BookProvider");
  }
  return context;
}
