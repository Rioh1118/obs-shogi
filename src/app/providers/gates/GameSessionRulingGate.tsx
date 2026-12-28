import type { ReactNode } from "react";
import { GameSessionProvider } from "@/entities/game-session";
import { useGameRuling } from "@/features/game-ruling";

/** アンマウントすると、実行中の対局の裁定を返せない。棋譜を閉じてもアンマウントされない位置に配置する必要がある。 */
export function GameSessionRulingGate({ children }: { children: ReactNode }) {
  const ruling = useGameRuling();

  return <GameSessionProvider ruling={ruling}>{children}</GameSessionProvider>;
}
