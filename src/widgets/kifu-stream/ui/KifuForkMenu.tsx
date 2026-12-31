import { useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp, MoreHorizontal, Trash2 } from "lucide-react";
import type { StreamRow } from "@/entities/game";
import type { BranchIndex } from "@/entities/kifu/model/branch";
import { placeBelowOrAbove, placeBeside } from "@/shared/lib/popoverPlacement";
import { useDismiss } from "@/shared/ui/popover/useDismiss";
import { useFixedPlacement } from "@/shared/ui/popover/useFixedPlacement";
import { forkOptionsOf, type ForkOption } from "@/widgets/kifu-stream/lib/forkOptions";
import { kifuForkMenuId } from "@/widgets/kifu-stream/lib/rowId";
import {
  KifuActionDivider,
  KifuActionItem,
  KifuActionMenu,
} from "@/widgets/kifu-stream/ui/KifuActionMenu";
import "@/widgets/kifu-stream/ui/KifuForkMenu.scss";

type RowProps = {
  option: ForkOption;
  busy: boolean;
  onSelect: () => void;
  onToggleActions: (anchorRect: DOMRect) => void;
};

function ForkMenuRow({ option, busy, onSelect, onToggleActions }: RowProps) {
  const rowRef = useRef<HTMLDivElement>(null);

  const toggleActions = () => {
    if (rowRef.current) onToggleActions(rowRef.current.getBoundingClientRect());
  };

  const onLeftPress = (run: () => void) => (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    run();
  };

  const handleContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    toggleActions();
  };

  return (
    <div ref={rowRef} className="kifu-forkmenu__row" role="none" onContextMenu={handleContextMenu}>
      <button
        type="button"
        className="kifu-forkmenu__item"
        role="menuitemradio"
        aria-checked={option.isSelected}
        data-selected={option.isSelected ? "1" : "0"}
        onPointerDown={onLeftPress(onSelect)}
      >
        <span className="kifu-forkmenu__tag">{option.label}</span>
        <span className="kifu-forkmenu__move" title={option.move}>
          {option.move}
        </span>
        <span className="kifu-forkmenu__check">{option.isSelected ? "✓" : ""}</span>
      </button>

      <button
        type="button"
        className="kifu-forkmenu__more"
        aria-label="分岐の操作"
        disabled={busy}
        onPointerDown={onLeftPress(toggleActions)}
      >
        <MoreHorizontal size={16} />
      </button>
    </div>
  );
}

type Props = {
  row: StreamRow;
  anchorEl: HTMLButtonElement;
  busy: boolean;
  onSelect: (forkIndex: number | null) => void;
  onSwap: (target: BranchIndex, dir: "up" | "down") => void;
  onDelete: (target: BranchIndex) => void;
  onEscape: () => void;
  onPressOutside: () => void;
};

type OpenActions = { target: BranchIndex; anchorRect: DOMRect };

/** 本譜と変化から、表示する手順を選択するメニュー。項目ごとに、入れ替えと削除のメニューを開く。 */
export default function KifuForkMenu({
  row,
  anchorEl,
  busy,
  onSelect,
  onSwap,
  onDelete,
  onEscape,
  onPressOutside,
}: Props) {
  const menuRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const [actions, setActions] = useState<OpenActions | null>(null);

  useDismiss({
    onEscape,
    onPressOutside,
    inside: () => [menuRef.current, actionsRef.current, anchorEl],
  });
  const position = useFixedPlacement(menuRef, (size, viewport) =>
    placeBelowOrAbove(anchorEl.getBoundingClientRect(), size, viewport),
  );

  const options = forkOptionsOf(row);
  const actionsOption = options.find((option) => option.branchIndex === actions?.target);

  const toggleActions = (target: BranchIndex, anchorRect: DOMRect) => {
    if (busy) return;
    setActions((prev) => (prev?.target === target ? null : { target, anchorRect }));
  };

  const handleSwap = (target: BranchIndex, dir: "up" | "down") => {
    onSwap(target, dir);
    setActions(null);
  };

  return createPortal(
    <div
      ref={menuRef}
      id={kifuForkMenuId(row.te)}
      className="kifu-forkmenu"
      style={position}
      role="menu"
      aria-label={`${row.te}手目の分岐`}
      onPointerDown={(e) => e.stopPropagation()}
      onScroll={() => setActions(null)}
    >
      {options.map((option) => (
        <ForkMenuRow
          key={option.branchIndex}
          option={option}
          busy={busy}
          onSelect={() => onSelect(option.forkIndex)}
          onToggleActions={(anchorRect) => toggleActions(option.branchIndex, anchorRect)}
        />
      ))}

      {actions && actionsOption && (
        <KifuActionMenu
          ref={actionsRef}
          label="分岐の操作"
          place={(size, viewport) => placeBeside(actions.anchorRect, size, viewport)}
        >
          <KifuActionItem
            icon={<ChevronUp size={16} aria-hidden="true" />}
            disabled={busy || !actionsOption.canMoveUp}
            onClick={() => handleSwap(actions.target, "up")}
          >
            上へ
          </KifuActionItem>
          <KifuActionItem
            icon={<ChevronDown size={16} aria-hidden="true" />}
            disabled={busy || !actionsOption.canMoveDown}
            onClick={() => handleSwap(actions.target, "down")}
          >
            下へ
          </KifuActionItem>
          <KifuActionDivider />
          <KifuActionItem
            icon={<Trash2 size={16} aria-hidden="true" />}
            danger
            disabled={busy}
            onClick={() => onDelete(actions.target)}
          >
            削除
          </KifuActionItem>
        </KifuActionMenu>
      )}
    </div>,
    document.body,
  );
}
