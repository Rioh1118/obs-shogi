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

const PARTS = [
  { part: "list" },
  { part: "gote-hand" },
  { part: "board", label: "盤" },
  { part: "sente-hand" },
  { part: "moves", label: "指し手" },
  { part: "candidates", label: "候補手" },
] as const;

function LayoutPreview({ layout }: { layout: WorkspaceLayout }) {
  return (
    <span className={`layoutPreview layoutPreview--${layout}`} aria-hidden="true">
      {PARTS.map((item) => (
        <span key={item.part} className={`layoutPreview__part layoutPreview__part--${item.part}`}>
          {"label" in item && item.label}
        </span>
      ))}
    </span>
  );
}

export function WorkspaceLayoutSection({ save }: { save: SaveDisplayConfig }) {
  const { config } = useAppConfig();

  return (
    <SSection title="作業画面の配置">
      <SRadioGroup
        name="workspace-layout"
        layout="card"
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
