import "@/shared/ui/Brand.scss";

/** タイトルバーに表示する、アプリのアイコンと名前。 */
export function Brand() {
  return (
    <div className="brand">
      <img className="brand__mark" src="/icon.svg" alt="" width={16} height={19} />
      <div className="brand__name">
        <span className="brand__obs">obs</span>
        <span className="brand__shogi">shogi</span>
      </div>
    </div>
  );
}
