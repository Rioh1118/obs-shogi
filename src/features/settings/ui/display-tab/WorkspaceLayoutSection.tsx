import {
  resolveWorkspaceLayout,
  useAppConfig,
  WORKSPACE_LAYOUTS,
  type WorkspaceLayout,
} from "@/entities/app-config";
import type { SaveDisplayConfig } from "@/features/settings/model/useSaveDisplayConfig";
import { SSection } from "@/features/settings/ui/kit";
import SRadioGroup from "@/features/settings/ui/kit/SRadioGroup";
import "@/features/settings/ui/display-tab/WorkspaceLayoutSection.scss";

const PARTS: Record<WorkspaceLayout, readonly string[]> = {
  standard: ["list", "hand", "board", "hand", "moves", "candidates"],
  "wide-board": ["list", "hand", "board", "hand", "candidates", "moves"],
};

function LayoutPreview({ layout }: { layout: WorkspaceLayout }) {
  return (
    <span className={`layoutPreview layoutPreview--${layout}`} aria-hidden="true">
      {PARTS[layout].map((part, i) => (
        <i key={i} className={`layoutPreview__part layoutPreview__part--${part}`} />
      ))}
    </span>
  );
}

export function WorkspaceLayoutSection({ save }: { save: SaveDisplayConfig }) {
  const { config } = useAppConfig();

  return (
    <SSection title="作業画面の配置" description="選択すると、すぐに切り替わります。">
      <SRadioGroup
        name="workspace-layout"
        layout="grid"
        columns={2}
        value={resolveWorkspaceLayout(config?.workspace_layout)}
        onChange={(value) => save({ workspace_layout: value })}
        options={WORKSPACE_LAYOUTS.map(({ key, label, hint }) => ({
          value: key,
          label,
          description: (
            <>
              <LayoutPreview layout={key} />
              <span className="displayTab__modeHint">{hint}</span>
            </>
          ),
        }))}
      />
    </SSection>
  );
}
