import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import "@/shared/ui/page-head/PageHead.scss";

type Props = {
  title: string;
  onBack: () => void;
  /** 戻る先の画面の名前 */
  backTo?: string;
  /** 右端に表示する操作 */
  aside?: ReactNode;
};

/** `Modal` の `variant="page"` の画面の、上端の見出し。 */
export function PageHead({ title, onBack, backTo = "作業画面", aside }: Props) {
  return (
    <header className="page-head">
      <button type="button" className="page-head__back" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" />
        {backTo}に戻る
      </button>
      <h2 className="page-head__title">{title}</h2>
      {aside && <div className="page-head__aside">{aside}</div>}
    </header>
  );
}
