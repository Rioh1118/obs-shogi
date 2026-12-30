import { Bookmark, Search, type LucideIcon } from "lucide-react";
import { useCommandKey, withKey, type CommandId } from "@/entities/keybinding";
import { useURLParams, type ModalType } from "@/shared/lib/router/useURLParams";
import "@/widgets/sidebar/ui/SidebarNav.scss";

type ItemProps = {
  command: CommandId;
  modal: ModalType;
  label: string;
  icon: LucideIcon;
};

function NavItem({ command, modal, label, icon: Icon }: ItemProps) {
  const { openModal } = useURLParams();
  const key = useCommandKey(command);

  return (
    <button
      type="button"
      className="sidebar-nav__item"
      title={key === null ? undefined : withKey(label, key)}
      onClick={() => openModal(modal)}
    >
      <Icon size={16} aria-hidden="true" />
      {label}
    </button>
  );
}

/** 棋譜の一覧の上に表示する、保存したデータから探す操作。 */
export function SidebarNav() {
  return (
    <nav className="sidebar-nav" aria-label="検索と課題局面">
      <NavItem command="fileSearch.open" modal="file-search" label="棋譜を検索" icon={Search} />
      <NavItem
        command="studyPositions.open"
        modal="study-positions"
        label="課題局面"
        icon={Bookmark}
      />
    </nav>
  );
}
