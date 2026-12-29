import { DROP_ID, type DropData } from "@/widgets/file-tree/lib/dnd";
import { useDroppable } from "@dnd-kit/core";
import type { ReactNode } from "react";

function ScrollDropZone({ rootPath, children }: { rootPath: string | null; children: ReactNode }) {
  const { setNodeRef } = useDroppable({
    id: DROP_ID.blank,
    disabled: !rootPath,
    data: { destDir: rootPath ?? "" } satisfies DropData,
  });

  return (
    <div className="file-tree__scroll" ref={setNodeRef}>
      {children}
    </div>
  );
}

export default ScrollDropZone;
