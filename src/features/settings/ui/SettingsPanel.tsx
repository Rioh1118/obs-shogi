import { useURLParams } from "@/shared/lib/router/useURLParams";

import EngineTab from "@/features/settings/ui/tabs/EngineTab";

import ModalHead from "@/shared/ui/ModalHead";
import "@/features/settings/ui/SettingsPanel.scss";
import SettingsTabButton from "@/features/settings/ui/SettingsTabButton";
import { TABS, type TabKey } from "@/features/settings/model/tabs";
import { useSetupNeeds } from "@/features/settings/model/useSetupNeeds";
import WorkspaceTab from "@/features/settings/ui/tabs/WorkspaceTab";
import DisplayTab from "@/features/settings/ui/tabs/DisplayTab";
import KeybindingsTab from "@/features/settings/ui/keybindings-tab/KeybindingsTab";

function isTabKey(value: unknown): value is TabKey {
  return TABS.some((t) => t.key === value);
}

function SettingsPanel() {
  const { params, updateParams } = useURLParams();
  const needs = useSetupNeeds();

  const tab: TabKey = isTabKey(params.tab) ? params.tab : "workspace";

  return (
    <div className="settings">
      <ModalHead title="設定" closable />

      <div className="settings__body">
        <nav className="settings__nav" aria-label="設定のタブ">
          {TABS.map((t) => (
            <SettingsTabButton
              key={t.key}
              active={tab === t.key}
              label={t.label}
              needsSetup={needs.has(t.key)}
              onClick={() => updateParams({ tab: t.key }, { replace: true })}
            />
          ))}
        </nav>

        <main className="settings__main" data-tab={tab}>
          <section className="settings__content">
            {tab === "workspace" && <WorkspaceTab />}
            {tab === "engine" && <EngineTab />}
            {tab === "display" && <DisplayTab />}
            {tab === "keybindings" && <KeybindingsTab />}
          </section>
        </main>
      </div>
    </div>
  );
}

export default SettingsPanel;
