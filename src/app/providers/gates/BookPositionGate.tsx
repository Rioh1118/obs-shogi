import type { ReactNode } from "react";
import { BookProvider } from "@/entities/book";
import { useGamePosition } from "@/entities/game";

/** アンマウントすると、開いている定跡を閉じる。ドックと、棋譜を閉じる操作でアンマウントされる要素の、外側に配置する必要がある。 */
export function BookPositionGate({ children }: { children: ReactNode }) {
  const view = useGamePosition();

  return <BookProvider currentSfen={view.currentSfen}>{children}</BookProvider>;
}
