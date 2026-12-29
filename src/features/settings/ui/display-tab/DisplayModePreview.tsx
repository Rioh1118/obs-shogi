import "@/features/settings/ui/display-tab/DisplayModePreview.scss";
import type { AnalysisDisplayMode } from "@/entities/analysis";
import { cx } from "@/features/settings/lib/cx";

function DisplayModePreview({ mode }: { mode: AnalysisDisplayMode }) {
  return (
    <span className={`displayModePreview displayModePreview--${mode}`} aria-hidden="true">
      {mode === "rows" &&
        [0, 1, 2, 3].map((n) => <i key={n} className="displayModePreview__fill" />)}

      {mode === "table" && (
        <>
          <span className="displayModePreview__cells displayModePreview__cells--head">
            {[0, 1, 2, 3].map((n) => (
              <i key={n} className="displayModePreview__cell" />
            ))}
          </span>
          {[0, 1, 2].map((n) => (
            <span key={n} className="displayModePreview__cells">
              {[0, 1, 2, 3].map((c) => (
                <i
                  key={c}
                  className={cx(
                    "displayModePreview__cell",
                    n === 0 && "displayModePreview__cell--best",
                  )}
                />
              ))}
            </span>
          ))}
        </>
      )}
    </span>
  );
}

export default DisplayModePreview;
