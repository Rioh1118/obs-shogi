import type { Color as OxColor, PieceType, Square as OxSquare } from "oxshogi";

import { Color, type Kind } from "@/shared/lib/shogi/values";

type Square = { x: number; y: number };

const PIECE_TYPE_OF_KIND: Record<Kind, PieceType> = {
  FU: "pawn",
  KY: "lance",
  KE: "knight",
  GI: "silver",
  KI: "gold",
  KA: "bishop",
  HI: "rook",
  OU: "king",
  TO: "promPawn",
  NY: "promLance",
  NK: "promKnight",
  NG: "promSilver",
  UM: "horse",
  RY: "dragon",
};

export function pieceTypeOfKind(kind: Kind): PieceType {
  return PIECE_TYPE_OF_KIND[kind];
}

export function colorOfOxColor(color: OxColor): Color {
  return color === "black" ? Color.Black : Color.White;
}

export function oxColorOfColor(color: Color): OxColor {
  return color === Color.Black ? "black" : "white";
}

export function squareOfOxSquare(square: OxSquare): Square {
  return { x: square.file, y: square.rank };
}
