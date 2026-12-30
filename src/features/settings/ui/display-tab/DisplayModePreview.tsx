import "@/features/settings/ui/display-tab/DisplayModePreview.scss";
import type { AnalysisDisplayMode } from "@/entities/analysis";
import { GOTE_GLYPH, SENTE_GLYPH } from "@/shared/lib/turn";

const SAMPLES = [
  { move: "３六歩", score: "+108", rest: `${GOTE_GLYPH}７三桂 ${SENTE_GLYPH}６八玉` },
  { move: "６八玉", score: "+85", rest: `${GOTE_GLYPH}７三桂 ${SENTE_GLYPH}３六歩` },
  { move: "６六歩", score: "+70", rest: `${GOTE_GLYPH}７三桂 ${SENTE_GLYPH}５六銀` },
];

function DisplayModePreview({ mode }: { mode: AnalysisDisplayMode }) {
  return (
    <span className={`displayModePreview displayModePreview--${mode}`} aria-hidden="true">
      {SAMPLES.map(({ move, score, rest }) => (
        <span key={move} className="displayModePreview__row">
          {mode === "table" && <span>{`${SENTE_GLYPH}${move}`}</span>}
          <span className="displayModePreview__score">{score}</span>
          <span className="displayModePreview__line">{`${SENTE_GLYPH}${move} ${rest}`}</span>
        </span>
      ))}
    </span>
  );
}

export default DisplayModePreview;
