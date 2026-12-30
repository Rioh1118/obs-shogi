import type { LucideIcon } from "lucide-react";
import { useCommandKey, withKey, type CommandId } from "@/entities/keybinding";

type Props = {
  /** ツールチップに表示するキーの操作 */
  command: CommandId;
  label: string;
  /** ツールチップの文。省略した場合は、キーの割り当てがある間だけ、`label` とキーを表示する */
  description?: string;
  icon?: LucideIcon;
  onClick: () => void;
};

/** 名前を表示するボタン。 */
export function HeaderTextButton({ command, label, description, icon: Icon, onClick }: Props) {
  const key = useCommandKey(command);
  const hasTooltip = description !== undefined || key !== null;

  return (
    <button
      type="button"
      className="app-header__action"
      title={hasTooltip ? withKey(description ?? label, key) : undefined}
      onClick={onClick}
    >
      {Icon && <Icon size={16} aria-hidden="true" />}
      {label}
    </button>
  );
}
