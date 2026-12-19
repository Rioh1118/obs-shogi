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

/**
 * macOS のメニューに置く操作。並びと語は `src-tauri/src/app_menu.rs` の `LAYOUT` が持ち、
 * この一覧と同じ並びであることは `api/__tests__/appMenuWire.check.test.ts` が見る
 */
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

/**
 * 項目の右に出すキー。メニューの項目が受けるキー（既定の表の `macosMenu`）があればそれ、
 * 無ければ、その操作のキーの並びから出せる最初の1つ。割り当てを読み終えていなければ（`null`）、
 * メニューの項目が受けるキーだけを出す
 */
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

/**
 * 操作の項目のいまの状態。押せるかは、キーを受けたときと同じ判定（`runnableHandler`）で決める。
 * 手が置かれていないか、受ける場所が効いていない（モーダルが開いている）か、できない状態か、
 * 割り当てを読み終えていない（受けない条件2）なら灰色
 */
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

/** 項目を押したとき。キーを受けたときと同じく、変換中・できない状態・まだ読んでいないときは何もしない */
function runFromMenu(id: string, composing: boolean, loaded: boolean): void {
  if (!isMenuCommand(id)) {
    console.error("[appMenu] メニューに無い操作の項目が押された:", id);
    return;
  }
  if (composing || !loaded) return;
  runnableHandler(id, document.activeElement)?.run({ repeat: false });
}

/**
 * macOS のメニューの操作の項目を、ページの操作に繋ぐ。返す関数で外す。
 *
 * 項目の灰色とキーは、ページの DOM が変わるか、手が置かれ外れるか、割り当てが変わる（ファイルを読み直した）たびに、
 * 1フレームにまとめて計算し直し、変わったときだけ送る。
 * Tauri はメニューを開いた出来事を出さないので、開く前に問い合わせることはできない。
 * モーダルの開閉とボタンの押せる・押せないは DOM に出る。外すときは全部を灰色に戻す（ページが受けられなくなるため）
 */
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
