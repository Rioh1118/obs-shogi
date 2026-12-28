import { useEffect, useRef } from "react";
import { keybindingsFileNotices, useResolvedKeybindings } from "@/entities/keybinding";
import { removeRetiredKeybindings } from "@/features/settings/model/removeRetiredKeybindings";
import { useOpenKeybindingsFolder } from "@/features/settings/model/useOpenKeybindingsFolder";
import { useNotify } from "@/shared/lib/notification/useNotifications";

const BANDS = [
  { action: "openLocation", dismissKey: "keybindings-file-notice" },
  { action: "removeRetired", dismissKey: "keybindings-retired-notice" },
] as const;

export function KeybindingsFileBridge() {
  const resolved = useResolvedKeybindings();
  const { notify, dismissByKey } = useNotify();
  const file = resolved?.file;

  const openFileLocation = useOpenKeybindingsFolder();
  const shown = useRef(new Map<string, string>());

  useEffect(() => {
    if (!file) return;
    const notices = keybindingsFileNotices(file).filter((notice) => notice.inBand);
    const actions = { openLocation: openFileLocation, removeRetired: removeRetiredKeybindings };
    for (const { action, dismissKey } of BANDS) {
      const band = notices.find((notice) => notice.action === action);
      if (!band) {
        shown.current.delete(dismissKey);
        dismissByKey(dismissKey);
        continue;
      }
      const text = `${band.title}\n${band.body}`;
      if (shown.current.get(dismissKey) === text) continue;
      shown.current.set(dismissKey, text);
      notify({
        tier: band.tier,
        presentation: "banner",
        dismissKey,
        title: band.title,
        body: band.body,
        actions: [actions[action]],
      });
    }
  }, [file, notify, dismissByKey, openFileLocation]);

  return null;
}
