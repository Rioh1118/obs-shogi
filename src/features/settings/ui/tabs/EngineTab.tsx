import "@/features/settings/ui/tabs/EngineTab.scss";

import { useEnginePresets } from "@/entities/engine-presets";
import EngineFolderSections from "@/features/settings/ui/engine-files-tab/EngineFolderSections";
import MateSearchSection from "@/features/settings/ui/engine-tab/MateSearchSection";
import { PresetSection } from "@/features/settings/ui/engine-tab/PresetSection";
import { useScrollMore } from "@/shared/lib/useScrollMore";

export default function EngineTab() {
  const { state } = useEnginePresets();
  const tabRef = useScrollMore<HTMLDivElement>();

  return (
    <div className="engineTab" ref={tabRef}>
      <EngineFolderSections />
      <MateSearchSection presets={state.presets} />
      <PresetSection />
    </div>
  );
}
