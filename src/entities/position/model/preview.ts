import type { Color, Kind } from "@/shared/lib/shogi/values";

export type PreviewData = {
  /** 空の升は `null`。並びは `GameView` の `pieces` と同じ */
  board: readonly (readonly ({ readonly kind: Kind; readonly color: Color } | null)[])[];
  hands: Readonly<Record<Color, readonly Kind[]>>;
  tesuu: number;
  turn: Color;
  nodeId: string;
};
