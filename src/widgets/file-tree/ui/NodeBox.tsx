import type { ComponentPropsWithRef, ReactNode } from "react";
import { nodePathMarker } from "@/entities/file-tree";
import "@/widgets/file-tree/ui/NodeBox.scss";

type NodeBoxProps = {
  level: number;
  nodePath: string | null;
  children?: ReactNode;
  action?: ReactNode;
  isSelected?: boolean;
} & ComponentPropsWithRef<"div">;

function NodeBox({
  level,
  nodePath,
  children,
  action,
  isSelected,
  className,
  style,
  ref,
  ...rest
}: NodeBoxProps) {
  return (
    <div
      ref={ref}
      {...(nodePath !== null && nodePathMarker(nodePath))}
      className={`node-box ${isSelected ? "node-box__selected" : ""} ${className ?? ""}`}
      style={{
        paddingLeft: `${1.6 + level * 1.4}rem`,
        ...style,
      }}
      {...rest}
    >
      <div className="node-box__content">
        <div className="node-box__main">{children}</div>
        {action && <div className="node-box__actions">{action}</div>}
      </div>
    </div>
  );
}

export default NodeBox;
