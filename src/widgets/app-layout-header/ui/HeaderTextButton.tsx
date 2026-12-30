import type { LucideIcon } from "lucide-react";
import { useCommandKey, withKey, type CommandId } from "@/entities/keybinding";

type Props = {
  /** ツールチップに表示するキーの操作 */
  command: CommandId;
  label: string;
  /** ツールチップの文。省略した場合は、キーの割り当てがある間だけ、`label` とキーを表示する */
  description?: string;
  icon?: LucideIcon;
  /** 押せない理由。指定した場合は、ボタンを無効にして、ツールチップに表示する */
  refusal?: string | null;
  onClick: () => void;
};

/** 名前を表示するボタン。 */
export function HeaderTextButton({
  command,
  label,
  description,
  icon: Icon,
  refusal = null,
  onClick,
}: Props) {
  const key = useCommandKey(command);
  const hasTooltip = description !== undefined || key !== null;

  return (
    <button
      type="button"
      className="app-header__action"
      title={refusal ?? (hasTooltip ? withKey(description ?? label, key) : undefined)}
      disabled={refusal !== null}
      onClick={onClick}
    >
      {Icon && <Icon size={16} aria-hidden="true" />}
      {label}
    </button>
  );
}
