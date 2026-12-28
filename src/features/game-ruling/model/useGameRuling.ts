import { useMemo } from "react";
import { DEFAULT_GAME_RULES } from "@/entities/game";
import type { RulingAdapter } from "@/entities/game-session";
import { createRulingAdapter } from "@/features/game-ruling/lib/rulingAdapter";

/** `DEFAULT_GAME_RULES` で裁定する `RulingAdapter` を返す。コンポーネントがマウントされている間は、同じ値を返す。 */
export function useGameRuling(): RulingAdapter {
  return useMemo(() => createRulingAdapter(DEFAULT_GAME_RULES), []);
}
