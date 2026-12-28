import { use, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { TitleBarSlotContext } from "@/shared/ui/titleBarSlot";

/** 子をタイトルバーの中に表示する。`TitleBarSlotContext` の値がない場合は、呼び出した位置に表示する。 */
function TitleBarContent({ children }: { children: ReactNode }) {
  const slot = use(TitleBarSlotContext);

  return slot ? createPortal(children, slot) : <>{children}</>;
}

export default TitleBarContent;
