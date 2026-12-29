import { dockViewLabel } from "@/entities/dock";
import type { SaveDisplayConfig } from "@/features/settings/model/useSaveDisplayConfig";
import { SField, SSection, SSelect } from "@/features/settings/ui/kit";
import SRadioGroup from "@/features/settings/ui/kit/SRadioGroup";
import type { DockViewType } from "@/shared/lib/router/useURLParams";

type Props = {
  tabs: DockViewType[];
  /** 起動した時に開くタブ。最後に開いていたタブを開く設定の場合は `null` */
  startupTab: DockViewType | null;
  save: SaveDisplayConfig;
};

export function StartupTabSection({ tabs, startupTab, save }: Props) {
  return (
    <SSection title="起動時に開くタブ">
      <SRadioGroup
        name="dock-startup"
        value={startupTab === null ? "last" : "fixed"}
        onChange={(value) => save({ dock_startup_tab: value === "last" ? null : tabs[0] })}
        options={[
          { value: "last", label: "前回のもの", description: "最後に見ていたタブを開く" },
          { value: "fixed", label: "決めておく", description: "いつも同じタブを開く" },
        ]}
      />

      {startupTab !== null && (
        <SField label="開くタブ" inline>
          <SSelect
            value={startupTab}
            onChange={(e) => save({ dock_startup_tab: e.target.value })}
            options={tabs.map((key) => ({ value: key, label: dockViewLabel(key) }))}
          />
        </SField>
      )}
    </SSection>
  );
}
