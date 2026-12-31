import { SENTE_GLYPH, GOTE_GLYPH } from "@/shared/lib/turn";
import "@/widgets/game-board/ui/HandHeader.scss";

type HandSide = "sente" | "gote";

type Props = {
  side: HandSide;
  name?: string | null;
  boardRotated?: boolean;
  isTurn: boolean;
};

const SIDE_UI: Record<HandSide, { label: string; symbol: string }> = {
  sente: { label: "先手", symbol: SENTE_GLYPH },
  gote: { label: "後手", symbol: GOTE_GLYPH },
};

export default function HandHeader({ side, name, boardRotated = false, isTurn }: Props) {
  const { label, symbol } = SIDE_UI[side];
  const raw = name ?? "";
  const isNearSide = (side === "sente") !== boardRotated;

  return (
    <div
      className={[
        "hand-header",
        boardRotated && "hand-header--counterRotate",
        isTurn && "hand-header--turn",
        isNearSide && "hand-header--near",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="hand-header__who">
        <span className="hand-header__symbol" aria-label={label}>
          {symbol}
        </span>
        <span className={`hand-header__name ${raw ? "" : "hand-header__name--empty"}`} title={raw}>
          {raw || "—"}
        </span>
      </div>

      <span className="hand-header__turn">{isTurn && "手番"}</span>
    </div>
  );
}
