import "@/widgets/file-tree/ui/FileIcon.scss";
import { Folder, FolderOpen } from "lucide-react";
import { SENTE_GLYPH } from "@/shared/lib/turn";

type FileIconProps = {
  type: "folder" | "kif-file";
  isOpen?: boolean;
};

export default function FileIcon({ type, isOpen }: FileIconProps) {
  function getIcon() {
    switch (type) {
      case "folder":
        return isOpen ? <FolderOpen size={14} /> : <Folder size={14} />;
      case "kif-file":
        return SENTE_GLYPH;
    }
  }
  return (
    <span className="file-icon" role="img" aria-hidden="true">
      {getIcon()}
    </span>
  );
}
