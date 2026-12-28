import {
  PendingKeys,
  useKeybindingReceiver,
  useKeybindingsFileLoader,
} from "@/entities/keybinding";
import { CloseGuard, useWindowCommands } from "@/features/app-window";
import { useGuideCommand } from "@/features/settings/model/useGuideCommand";
import { KeybindingsFileBridge } from "@/app/providers/bridges/KeybindingsFileBridge";

export function AppWide() {
  useKeybindingsFileLoader();
  useKeybindingReceiver();
  useWindowCommands();
  useGuideCommand();

  return (
    <>
      <KeybindingsFileBridge />
      <PendingKeys />
      <CloseGuard />
    </>
  );
}
