import { ArrowLeft } from "lucide-react";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { useSettingsLeave } from "@/features/settings/model/settingsLeave";
import { TABS, type TabKey } from "@/features/settings/model/tabs";
import { useSetupNeeds } from "@/features/settings/model/useSetupNeeds";
import SettingsTabButton from "@/features/settings/ui/SettingsTabButton";
import KeybindingsTab from "@/features/settings/ui/keybindings-tab/KeybindingsTab";
import DisplayTab from "@/features/settings/ui/tabs/DisplayTab";
import EngineTab from "@/features/settings/ui/tabs/EngineTab";
import WorkspaceTab from "@/features/settings/ui/tabs/WorkspaceTab";
import AppUpdateSection from "@/features/settings/ui/update-tab/AppUpdateSection";
import { useScrollMore } from "@/shared/lib/useScrollMore";
import "@/features/settings/ui/SettingsPanel.scss";

function isTabKey(value: unknown): value is TabKey {
  return TABS.some((t) => t.key === value);
}

function SettingsPanel({ onClose }: { onClose: () => void }) {
  const { params, updateParams } = useURLParams();
  const leave = useSettingsLeave();
  const needs = useSetupNeeds();
  const mainRef = useScrollMore<HTMLElement>();

  const tab: TabKey = isTabKey(params.tab) ? params.tab : "engine";
  const select = (key: TabKey) => {
    if (key !== tab) leave(() => updateParams({ tab: key }, { replace: true }));
  };

  return (
    <div className="settings">
      <header className="settings__head">
        <button type="button" className="settings__back" onClick={onClose}>
          <ArrowLeft size={16} aria-hidden="true" />
          作業画面に戻る
        </button>
        <h2 className="settings__title">設定</h2>
      </header>

      <div className="settings__body">
        <nav className="settings__nav" aria-label="設定のタブ">
          {TABS.map(({ key, label, icon }) => (
            <SettingsTabButton
              key={key}
              active={tab === key}
              label={label}
              icon={icon}
              needsSetup={needs.has(key)}
              onClick={() => select(key)}
            />
          ))}
        </nav>

        <main className="settings__main" data-tab={tab} ref={mainRef}>
          {tab === "engine" && <EngineTab />}
          {tab === "display" && <DisplayTab />}
          {tab === "keybindings" && <KeybindingsTab />}
          {tab === "workspace" && <WorkspaceTab />}
          {tab === "update" && <AppUpdateSection />}
        </main>
      </div>
    </div>
  );
}

export default SettingsPanel;
