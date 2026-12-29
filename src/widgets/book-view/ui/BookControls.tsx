import { FolderOpen, X, type LucideIcon } from "lucide-react";
import { useBook } from "@/entities/book";
import { useBookOpening } from "@/widgets/book-view/model/useBookOpening";
import { BookStatus } from "@/widgets/book-view/ui/BookStatus";
import "@/widgets/book-view/ui/BookControls.scss";

type BookIconButtonProps = {
  icon: LucideIcon;
  label: string;
  disabled: boolean;
  onClick: () => void;
};

function BookIconButton({ icon: Icon, label, disabled, onClick }: BookIconButtonProps) {
  return (
    <button
      type="button"
      className="book-controls__iconBtn"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
    >
      <Icon className="book-controls__icon" />
    </button>
  );
}

function BookControls() {
  const { info, view, close } = useBook();
  const { browse } = useBookOpening();
  const isOpening = view.kind === "opening";

  return (
    <div className="book-controls">
      <div className="book-controls__status">
        <BookStatus view={view} info={info} />
      </div>

      <div className="book-controls__actions" role="group" aria-label="定跡">
        <BookIconButton
          icon={FolderOpen}
          label="定跡を開く"
          disabled={isOpening}
          onClick={() => void browse()}
        />
        <BookIconButton
          icon={X}
          label={isOpening ? "開くのを中止" : "定跡を閉じる"}
          disabled={info === null && !isOpening}
          onClick={close}
        />
      </div>
    </div>
  );
}

export default BookControls;
