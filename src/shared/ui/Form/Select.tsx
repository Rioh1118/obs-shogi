import { ChevronDown } from "lucide-react";
import { useState, useRef, useEffect, useLayoutEffect, type CSSProperties } from "react";
import {
  placeDropDown,
  unclampedHeightOf,
  verticalBoundsOfFixedAncestor,
  type DropDownPlacement,
} from "@/shared/lib/popoverPlacement";
import "@/shared/ui/Form/Select.scss";

type Option<T extends string> = {
  value: T;
  label: string;
};

type SelectProps<T extends string> = {
  label: string;
  id: string;
  options: readonly Option<T>[];
  /** 選択している値。`options` にない値の場合は、`placeholder` を表示する */
  value: T | "";
  onChange: (value: T) => void;
  placeholder?: string;
};

function Select<T extends string>({
  label,
  id,
  options,
  value,
  onChange,
  placeholder,
}: SelectProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const [buttonWidthAtOpen, setButtonWidthAtOpen] = useState(0);
  const [menuAt, setMenuAt] = useState<DropDownPlacement | null>(null);

  const selectedLabel =
    options.find((o) => o.value === value)?.label || placeholder || "選択してください";

  useEffect(() => {
    const handleClickOutside = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleClickOutside);
    return () => document.removeEventListener("pointerdown", handleClickOutside);
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return;

    const place = () => {
      const button = buttonRef.current;
      const menu = menuRef.current;
      if (!button || !menu) return;
      setMenuAt(
        placeDropDown(
          button.getBoundingClientRect(),
          { width: menu.offsetWidth, height: unclampedHeightOf(menu) },
          { width: window.innerWidth, height: window.innerHeight },
          verticalBoundsOfFixedAncestor(button),
        ),
      );
    };
    const placeOnOuterScroll = (event: Event) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      place();
    };
    const blockOuterWheel = (event: WheelEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      event.preventDefault();
    };

    const close = () => setIsOpen(false);
    const closeOnTab = (event: KeyboardEvent) => {
      if (event.key === "Tab") close();
    };

    place();
    window.addEventListener("resize", close);
    window.addEventListener("scroll", placeOnOuterScroll, true);
    window.addEventListener("wheel", blockOuterWheel, { capture: true, passive: false });
    document.addEventListener("keydown", closeOnTab);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", placeOnOuterScroll, true);
      window.removeEventListener("wheel", blockOuterWheel, { capture: true });
      document.removeEventListener("keydown", closeOnTab);
    };
  }, [isOpen]);

  // macOS の WebKit は、クリックしたボタンにフォーカスを移動しない。
  // https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/button#clicking_and_focus
  const focusButton = () => buttonRef.current?.focus();

  const toggle = () => {
    if (!isOpen) setButtonWidthAtOpen(buttonRef.current?.offsetWidth ?? 0);
    setIsOpen((prev) => !prev);
    focusButton();
  };

  const menuStyle: CSSProperties = menuAt
    ? {
        top: menuAt.top,
        left: menuAt.left,
        maxHeight: menuAt.maxHeight,
        minWidth: buttonWidthAtOpen,
      }
    : { top: 0, left: 0, minWidth: buttonWidthAtOpen, visibility: "hidden" };

  const handleSelect = (next: T) => {
    onChange(next);
    setIsOpen(false);
  };

  return (
    <div className="form__field" ref={ref}>
      <label htmlFor={id} className="form__label">
        {label}
      </label>
      <div className="form__select-wrap">
        <input type="hidden" name={id} value={value} />
        <button
          type="button"
          ref={buttonRef}
          className="form__select-button"
          onClick={toggle}
          id={id}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
        >
          <span>{selectedLabel}</span>
          <ChevronDown className="form__select-icon" size={18} />
        </button>
        {isOpen && (
          <ul
            ref={menuRef}
            className="form__select-menu"
            role="listbox"
            style={menuStyle}
            onClick={focusButton}
          >
            {options.map((option) => (
              <li
                key={option.value}
                className={`form__select-option${option.value === value ? " is-selected" : ""}`}
                role="option"
                aria-selected={option.value === value}
                onClick={() => handleSelect(option.value)}
              >
                {option.label}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default Select;
