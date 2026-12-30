import { createContext } from "react";

import type { BookContextType } from "@/entities/book/model/types";

export const BookContext = createContext<BookContextType | null>(null);
