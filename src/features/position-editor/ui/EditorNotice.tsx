import InlineNotice from "@/shared/ui/notification/InlineNotice";
import type { PositionIssue } from "@/entities/position/lib/inspectPosition";

type EditorNoticeProps = {
  issues: PositionIssue[];
};

function EditorNotice({ issues }: EditorNoticeProps) {
  if (issues.length === 0) return null;

  return (
    <InlineNotice
      tier="danger"
      title="規則に反する配置があります"
      body={issues.map((issue) => `・${issue.message}`).join("\n")}
    />
  );
}

export default EditorNotice;
