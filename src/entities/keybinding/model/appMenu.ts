import {
  listenAppMenuCommand,
  updateAppMenu,
  type CommandItemState,
} from "@/entities/keybinding/api/appMenu";
import { parseKeySequence } from "@/entities/keybinding/lib/keySequence";
import { menuAcceleratorOf } from "@/entities/keybinding/lib/menuAccelerator";
import {
  runnableHandler,
  subscribeRegistrations,
} from "@/entities/keybinding/model/commandHandlers";
import type { CommandId } from "@/entities/keybinding/model/commands";
import {
  DEFAULT_KEYBINDINGS,
  type Keybinding,
} from "@/entities/keybinding/model/defaultKeybindings";
import {
  resolvedKeybindingsFor,
  subscribeKeybindings,
} from "@/entities/keybinding/model/keybindingsStore";
import type { Platform } from "@/shared/lib/platform";

export const APP_MENU_COMMANDS = [
  "settings.open",
  "kifu.create",
  "fileSearch.open",
  "sidebar.toggle",
  "window.minimize",
  "window.zoom",
  "guide.open",
] as const satisfies readonly CommandId[];

type MenuCommand = (typeof APP_MENU_COMMANDS)[number];

function isMenuCommand(id: string): id is MenuCommand {
  return (APP_MENU_COMMANDS as readonly string[]).includes(id);
}

export function menuAccelerators(
  bindings: readonly Keybinding[] | null,
): Record<MenuCommand, string | null> {
  const entries = APP_MENU_COMMANDS.map((command) => {
    const menuKey = DEFAULT_KEYBINDINGS.find((row) => row.command === command)?.macosMenu;
    const fixed = menuKey ? parseKeySequence(menuKey, "macos") : null;
    const sequences = fixed
      ? [fixed]
      : (bindings ?? []).filter((b) => b.command === command).map((b) => b.sequence);
    return [command, menuAcceleratorOf(sequences)] as const;
  });
  return Object.fromEntries(entries) as Record<MenuCommand, string | null>;
}

function commandItemStates(bindings: readonly Keybinding[] | null): CommandItemState[] {
  const accelerators = menuAccelerators(bindings);
  return APP_MENU_COMMANDS.map((id) => {
    const handler = bindings === null ? null : runnableHandler(id, document.activeElement);
    return {
      id,
      enabled: handler !== null,
      accelerator: accelerators[id],
      text: handler?.menuLabel?.() ?? null,
    };
  });
}

function runFromMenu(id: string, composing: boolean, loaded: boolean): void {
  if (!isMenuCommand(id)) {
    console.error("[appMenu] メニューに無い操作の項目が押された:", id);
    return;
  }
  if (composing || !loaded) return;
  runnableHandler(id, document.activeElement)?.run({ repeat: false });
}

export function connectAppMenu(platform: Platform, isComposing: () => boolean): () => void {
  const bindings = () => resolvedKeybindingsFor(platform)?.bindings ?? null;
  let sent = "";
  let frame: number | null = null;

  const send = (items: CommandItemState[]) => {
    const key = JSON.stringify(items);
    if (key === sent) return;
    sent = key;
    updateAppMenu(items).catch((error: unknown) => {
      console.error("[appMenu] メニューの項目を変えられなかった:", error);
    });
  };
  const sync = () => {
    frame = null;
    send(commandItemStates(bindings()));
  };

  const schedule = () => {
    frame ??= requestAnimationFrame(sync);
  };
  // Tauri は、メニューを開いた時点のイベントを発行しないので、項目の状態を、変わるたびに送る
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { subtree: true, childList: true, attributes: true });
  const unsubscribe = subscribeRegistrations(schedule);
  const unsubscribeKeybindings = subscribeKeybindings(schedule);
  sync();

  const unlisten = listenAppMenuCommand((id) =>
    runFromMenu(id, isComposing(), bindings() !== null),
  ).catch((error: unknown) => {
    console.error("[appMenu] メニューの項目を受けられない:", error);
    return () => {};
  });

  return () => {
    observer.disconnect();
    unsubscribe();
    unsubscribeKeybindings();
    if (frame !== null) cancelAnimationFrame(frame);
    void unlisten.then((stop) => stop());
    const accelerators = menuAccelerators(bindings());
    send(
      APP_MENU_COMMANDS.map((id) => ({
        id,
        enabled: false,
        accelerator: accelerators[id],
        text: null,
      })),
    );
  };
}
