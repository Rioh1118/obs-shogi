import type { LucideIcon } from "lucide-react";
import { useCommandKey, withKey, type CommandId } from "@/entities/keybinding";

type Props = {
  /** ツールチップに表示するキーの操作 */
  command: CommandId;
  label: string;
  icon: LucideIcon;
  iconSize?: number;
  className: string;
  onClick: () => void;
};

/** アイコンだけのボタン。名前は、ツールチップで表示する。 */
export function HeaderIconButton({
  command,
  label,
  icon: Icon,
  iconSize = 15,
  className,
  onClick,
}: Props) {
  const key = useCommandKey(command);

  return (
    <button
      type="button"
      className={className}
      title={withKey(label, key)}
      aria-label={label}
      onClick={onClick}
    >
      <Icon size={iconSize} aria-hidden="true" />
    </button>
  );
}
