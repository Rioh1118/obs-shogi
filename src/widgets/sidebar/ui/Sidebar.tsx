import type { ReactNode } from "react";
import "@/widgets/sidebar/ui/Sidebar.scss";

/** サイドバー。`isOpen` が false の場合は、内容をアンマウントする。 */
function Sidebar({ isOpen, children }: { isOpen: boolean; children: ReactNode }) {
  if (!isOpen) return null;
  return <div className="sidebar">{children}</div>;
}

export default Sidebar;
