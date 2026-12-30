import { ArrowLeft } from "lucide-react";
import "@/shared/ui/page-head/PageHead.scss";

type Props = {
  title: string;
  onBack: () => void;
};

/** `Modal` の `variant="page"` の画面の、上端の見出し。 */
export function PageHead({ title, onBack }: Props) {
  return (
    <header className="page-head">
      <button type="button" className="page-head__back" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" />
        作業画面に戻る
      </button>
      <h2 className="page-head__title">{title}</h2>
    </header>
  );
}
