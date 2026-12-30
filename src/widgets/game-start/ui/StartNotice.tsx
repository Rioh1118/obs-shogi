type Props = {
  tone: "danger" | "warning";
  title: string;
  text: string;
};

/** 対局を開始できない理由と、開始する前の注意。 */
export default function StartNotice({ tone, title, text }: Props) {
  return (
    <div className="game-start__notice" role={tone === "danger" ? "alert" : "status"}>
      <p className={`game-start__notice-title game-start__notice-title--${tone}`}>{title}</p>
      <p>{text}</p>
    </div>
  );
}
