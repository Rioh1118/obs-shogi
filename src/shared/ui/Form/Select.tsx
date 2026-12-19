import { ChevronDown } from "lucide-react";
import { useState, useRef, useEffect, useLayoutEffect, type CSSProperties } from "react";
import { placeDropDown, type DropDownPlacement } from "@/shared/lib/popoverPlacement";
import "@/shared/ui/Form/Select.scss";

type Option<T extends string> = {
  value: T;
  label: string;
};

type SelectProps<T extends string> = {
  label: string;
  id: string;
  options: readonly Option<T>[];
  /**
   * いま選ばれている値。
   *
   * **`options` に無い値を渡したら `placeholder` が出る。** 空文字を型に混ぜてあるのは、
   * 「まだ選んでいない」を呼び出し側が `"" as T` と書かずに表せるようにするため ——
   * そのキャストは「選択肢の外の値も渡せる」という嘘を通してしまう。
   * 空文字そのものを選択肢の値にしたいなら `T` に `""` を含めること。
   */
  value: T | "";
  /** 選択肢の値しか出さないので、空文字は返らない */
  onChange: (value: T) => void;
  placeholder?: string;
};

function verticalBoundsOfFixedAncestor(button: HTMLElement): { top: number; bottom: number } {
  for (let el = button.parentElement; el; el = el.parentElement) {
    if (getComputedStyle(el).position !== "fixed") continue;
    const rect = el.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom };
  }
  return { top: 0, bottom: window.innerHeight };
}

function unclampedHeightOf(el: HTMLElement): number {
  const borders = el.offsetHeight - el.clientHeight;
  return el.scrollHeight + borders;
}

/**
 * 値の集合を `options` から受け継ぐ。
 *
 * `string` で受けると、呼び出し側は `onChange` で必ず `as` を書くことになる
 * （`value` の集合が限定されているという不変条件を型が1つも表せない）。
 * 総称にすると、選択肢に無い綴りを `value` へ渡した時点で tsc が落とす。
 */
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

  // 外を押したら閉じる。pointerdown で聞く理由は `noDocumentMousedown.test.ts`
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

  // 押したボタン（macOS の WebKit）と一覧の中（`tabindex` の無い `ul`・`li`）は、押してもフォーカスを受け取らない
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
