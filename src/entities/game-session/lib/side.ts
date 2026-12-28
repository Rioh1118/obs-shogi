import {
  GOTE_GLYPH,
  GOTE_LABEL,
  SENTE_GLYPH,
  SENTE_LABEL,
  type TurnGlyph,
} from "@/shared/lib/turn";
import type { Side } from "@/entities/game-session/api/rust-types";

/** 対局の側の記号（☗ または ☖）を返す */
export function sideGlyph(side: Side): TurnGlyph {
  return side === "black" ? SENTE_GLYPH : GOTE_GLYPH;
}

/** 記号と名前（例: `☗先手`）を返す */
export function sideLabel(side: Side): string {
  return side === "black" ? SENTE_LABEL : GOTE_LABEL;
}
