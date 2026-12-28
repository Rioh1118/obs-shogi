/** 先手と後手。値は JKF と同じである。`Color.Black` は `0` なので、真偽値として評価すると偽になる */
export const Color = { Black: 0, White: 1 } as const;
export type Color = (typeof Color)[keyof typeof Color];

export type RawKind = "FU" | "KY" | "KE" | "GI" | "KI" | "KA" | "HI";

export type Kind = RawKind | "OU" | "TO" | "NY" | "NK" | "NG" | "UM" | "RY";

type Square = { x: number; y: number };

export type BoardMove = {
  /** 持ち駒を打つ手では `undefined` */
  from?: Square;
  to: Square;
  kind?: Kind;
  color?: Color;
};
