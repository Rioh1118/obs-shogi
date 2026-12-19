import "@/shared/ui/Spinner.scss";

type SpinnerProps = {
  /** 何を待っているか。`<対象>を<動作>中…`（design-system の content/voice-and-tone.md「待ち」） */
  label?: string;
  /** 語の後ろに添える数（`4,379局`）。読み上げの領域の外に置き、変わるたびに読ませない */
  count?: string;
  /** 行の中（語の左に小さく）か、領域の真ん中（語の上に大きく） */
  placement?: "inline" | "area";
};

/**
 * 待ちの輪（design-system の components/spinner.md）。
 *
 * 状態を言うのは語で、輪は止まっていないことだけを言う。名前を持つのが語だけなので、
 * 輪は読み上げから外す。
 */
function Spinner({ label = "読み込み中…", count, placement = "area" }: SpinnerProps) {
  return (
    <div className={`spinner spinner--${placement}`}>
      <span className="spinner__ring" aria-hidden="true" />
      <span className="spinner__text">
        <span role="status">{label}</span>
        {count && <span className="spinner__count">{count}</span>}
      </span>
    </div>
  );
}

export default Spinner;
