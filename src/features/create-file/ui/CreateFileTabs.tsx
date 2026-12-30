import type { KeyboardEvent } from "react";
import { moveRovingFocus } from "@/shared/lib/rovingFocus";

export type CreateFileTab = "board" | "import";

const TABS: readonly { tab: CreateFileTab; label: string }[] = [
  { tab: "board", label: "新しく作成" },
  { tab: "import", label: "テキストから取り込む" },
];

type Props = {
  selected: CreateFileTab;
  disabled: boolean;
  onSelect: (tab: CreateFileTab, by: "press" | "arrow") => void;
};

export default function CreateFileTabs({ selected, disabled, onSelect }: Props) {
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = moveRovingFocus(e, "tab");
    if (next !== null) onSelect(TABS[next].tab, "arrow");
  };

  return (
    <div
      className="create-file__tabs"
      role="tablist"
      aria-label="作成の方法"
      onKeyDown={handleKeyDown}
    >
      {TABS.map(({ tab, label }) => {
        const isSelected = tab === selected;
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            className={`create-file__tab ${isSelected ? "is-active" : ""}`}
            disabled={disabled}
            title={disabled ? "作成中は切り替えられません" : undefined}
            onClick={() => onSelect(tab, "press")}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
