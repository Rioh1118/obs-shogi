import type { KifuHeaderForm } from "@/entities/kifu/lib/kifuHeaderFields";

type Props = {
  fields: KifuHeaderForm["otherFields"];
  savesAsCsa: boolean;
};

/** 編集できない項目の一覧 */
export default function OtherHeaderFields({ fields, savesAsCsa }: Props) {
  return (
    <section className="kifu-header__others" aria-labelledby="kifu-header-others">
      <h3 className="kifu-header__others-head" id="kifu-header-others">
        その他の欄（変更できません）
        {savesAsCsa && <span className="kifu-header__others-note">保存すると残りません</span>}
      </h3>
      <dl className="kifu-header__others-list">
        {fields.map(([key, value]) => (
          <div className="kifu-header__other" key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
