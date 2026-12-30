import { ChevronDown, ChevronRight } from "lucide-react";
import "@/widgets/file-tree/ui/DirectoryToggleIcon.scss";

function DirectoryToggleIcon({ isExpanded }: { isExpanded?: boolean }) {
  return (
    <span className="node-toggle" aria-hidden="true">
      {isExpanded === true && <ChevronDown size={16} />}
      {isExpanded === false && <ChevronRight size={16} />}
    </span>
  );
}
export default DirectoryToggleIcon;
