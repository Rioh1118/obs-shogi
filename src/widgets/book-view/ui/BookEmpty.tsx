import { FolderOpen } from "lucide-react";
import Button from "@/shared/ui/Button/Button";
import type { BookOpenTarget } from "@/widgets/book-view/lib/openTargets";
import "@/widgets/book-view/ui/BookEmpty.scss";

type TargetListProps = {
  label: string;
  targets: readonly BookOpenTarget[];
  onOpen: (path: string) => void;
};

function TargetList({ label, targets, onOpen }: TargetListProps) {
  if (targets.length === 0) return null;
  return (
    <section className="book-empty__group">
      <h3 className="book-empty__label">{label}</h3>
      <ul className="book-empty__list">
        {targets.map(({ path, name, note }) => (
          <li key={path}>
            <button
              type="button"
              className="book-empty__item"
              onClick={() => onOpen(path)}
              title={path}
            >
              <span className="book-empty__name">{name}</span>
              <span className="book-empty__note">{note}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

type Props = {
  fromPreset: readonly BookOpenTarget[];
  recent: readonly BookOpenTarget[];
  onOpen: (path: string) => void;
  onBrowse: () => void;
};

/** 定跡を開いていない場合の表示。 */
function BookEmpty({ fromPreset, recent, onOpen, onBrowse }: Props) {
  return (
    <div className="book-empty">
      <p className="book-empty__lead">定跡を開くと、現局面の候補手がここに出ます。</p>

      <TargetList label="このエンジンの定跡" targets={fromPreset} onOpen={onOpen} />
      <TargetList label="最近開いた定跡" targets={recent} onOpen={onOpen} />

      <Button className="book-empty__browse" onClick={onBrowse}>
        <FolderOpen className="book-empty__icon" aria-hidden="true" />
        別の定跡を開く…
      </Button>
    </div>
  );
}

export default BookEmpty;
