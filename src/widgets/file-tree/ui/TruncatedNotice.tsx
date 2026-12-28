import NodeBox from "@/widgets/file-tree/ui/NodeBox";

function TruncatedNotice({ level }: { level: number }) {
  return (
    <NodeBox level={level} nodePath={null} className="node-box--static">
      <span className="file-tree__truncated">
        項目が多すぎるため、ここから先は読み込めていません（上限は変更できません）
      </span>
    </NodeBox>
  );
}

export default TruncatedNotice;
