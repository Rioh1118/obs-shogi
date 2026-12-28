import "@/shared/ui/Spinner.scss";

type SpinnerProps = {
  /** 待機している処理を示す語 */
  label?: string;
  /** 処理した件数。スクリーンリーダーは、変化を読み上げない */
  count?: string;
  placement?: "inline" | "area";
};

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
