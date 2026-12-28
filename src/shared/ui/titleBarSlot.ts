import { createContext } from "react";

/** `TitleBarContent` の表示先の要素。タイトルバーがない画面では `null` */
export const TitleBarSlotContext = createContext<HTMLElement | null>(null);
