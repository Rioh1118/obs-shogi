import { ChevronDown } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { useDropDownPlacement } from "@/shared/ui/popover/useDropDownPlacement";
import { usePressOutside } from "@/shared/ui/popover/usePressOutside";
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

type MenuProps<T extends string> = Pick<SelectProps<T>, "options" | "value"> & {
  buttonRef: RefObject<HTMLButtonElement | null>;
  minWidth: number;
  onSelect: (value: T) => void;
  onPress: () => void;
  onClose: () => void;
};

function SelectMenu<T extends string>({
  options,
  value,
  buttonRef,
  minWidth,
  onSelect,
  onPress,
  onClose,
}: MenuProps<T>) {
  const menuRef = useRef<HTMLUListElement>(null);
  const placement = useDropDownPlacement(buttonRef, menuRef, onClose);

  const closeOnTab = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Tab") onClose();
  });
  useEffect(() => {
    document.addEventListener("keydown", closeOnTab);
    return () => document.removeEventListener("keydown", closeOnTab);
  }, []);

  return (
    <ul
      ref={menuRef}
      className="form__select-menu"
      role="listbox"
      style={{ ...placement, minWidth }}
      onClick={onPress}
    >
      {options.map((option) => (
        <li
          key={option.value}
          className={`form__select-option${option.value === value ? " is-selected" : ""}`}
          role="option"
          aria-selected={option.value === value}
          onClick={() => onSelect(option.value)}
        >
          {option.label}
        </li>
      ))}
    </ul>
  );
}

function Select<T extends string>({
  label,
  id,
  options,
  value,
  onChange,
  placeholder,
}: SelectProps<T>) {
  const [openedWidth, setOpenedWidth] = useState<number | null>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const isOpen = openedWidth !== null;

  const close = () => setOpenedWidth(null);
  usePressOutside(() => [fieldRef.current], close);

  // macOS の WebKit は、クリックしたボタンにフォーカスを移動しない。
  // https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/button#clicking_and_focus
  const focusButton = () => buttonRef.current?.focus();

  const toggle = () => {
    setOpenedWidth(isOpen ? null : (buttonRef.current?.offsetWidth ?? 0));
    focusButton();
  };

  const handleSelect = (next: T) => {
    onChange(next);
    close();
  };

  return (
    <div className="form__field" ref={fieldRef}>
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
          <span>
            {options.find((o) => o.value === value)?.label || placeholder || "選択してください"}
          </span>
          <ChevronDown className="form__select-icon" size={18} />
        </button>
        {isOpen && (
          <SelectMenu
            options={options}
            value={value}
            buttonRef={buttonRef}
            minWidth={openedWidth}
            onSelect={handleSelect}
            onPress={focusButton}
            onClose={close}
          />
        )}
      </div>
    </div>
  );
}

export default Select;
