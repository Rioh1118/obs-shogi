import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type FocusEvent, type ReactNode } from "react";
import type { FilterMenuItemRole } from "@/features/study-positions-manager/ui/FilterMenuItem";
import { moveRovingFocus } from "@/shared/lib/rovingFocus";
import { useScrollMore } from "@/shared/lib/useScrollMore";
import { useDismiss } from "@/shared/ui/popover/useDismiss";
import "@/features/study-positions-manager/ui/FilterMenu.scss";

type PopoverProps = {
  name: string;
  itemRole: FilterMenuItemRole;
  head?: ReactNode;
  inside: () => readonly (Element | null)[];
  onClose: () => void;
  onEscape: () => void;
  children: ReactNode;
};

function Popover({ name, itemRole, head, inside, onClose, onEscape, children }: PopoverProps) {
  const itemsRef = useRef<HTMLDivElement>(null);
  const scrollRef = useScrollMore<HTMLDivElement>();
  useDismiss({ onEscape, onPressOutside: onClose, inside });

  useEffect(() => {
    const items = itemsRef.current;
    const initial =
      items?.querySelector<HTMLElement>('[aria-checked="true"]') ??
      items?.querySelector<HTMLElement>('[role^="menuitem"]');
    initial?.focus();
  }, []);

  const handleBlur = (e: FocusEvent) => {
    if (e.relatedTarget && !inside().some((el) => el?.contains(e.relatedTarget as Node))) onClose();
  };

  return (
    // `role="dialog"` の中では、文字のキーに割り当てた一覧の操作（j、k、e など）が動作しない
    <div className="filter-menu__popover" role="dialog" aria-label={name} onBlur={handleBlur}>
      {head}
      <div className="filter-menu__scroll" ref={scrollRef}>
        <div
          role="menu"
          aria-label={name}
          ref={itemsRef}
          onKeyDown={(e) => moveRovingFocus(e, itemRole)}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

type Props = {
  /** メニューの名前 */
  name: string;
  /** ボタンに表示する文 */
  label: string;
  icon: LucideIcon;
  look: "field" | "button" | "plain";
  isActive?: boolean;
  itemRole: FilterMenuItemRole;
  /** 項目の上に表示する要素 */
  head?: ReactNode;
  children: (close: () => void) => ReactNode;
};

/** 一覧の条件を選択するメニューと、メニューを開くボタン。 */
export function FilterMenu({
  name,
  label,
  icon: Icon,
  look,
  isActive = false,
  itemRole,
  head,
  children,
}: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const close = () => setIsOpen(false);
  const closeToButton = () => {
    close();
    buttonRef.current?.focus();
  };

  return (
    <div className={`filter-menu filter-menu--${look}`} ref={rootRef}>
      <button
        type="button"
        ref={buttonRef}
        className={`filter-menu__button ${isActive ? "filter-menu__button--active" : ""}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={`${name}: ${label}`}
        onClick={() => setIsOpen(!isOpen)}
      >
        <span className="filter-menu__label">{label}</span>
        <Icon size={14} aria-hidden="true" />
      </button>
      {isOpen && (
        <Popover
          name={name}
          itemRole={itemRole}
          head={head}
          inside={() => [rootRef.current]}
          onClose={close}
          onEscape={closeToButton}
        >
          {children(closeToButton)}
        </Popover>
      )}
    </div>
  );
}
