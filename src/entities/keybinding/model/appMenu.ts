import { listenAppMenuCommand, updateAppMenu, type CommandItemState } from "../api/appMenu";
import { parseKeySequence } from "../lib/keySequence";
import { menuAcceleratorOf } from "../lib/menuAccelerator";
import { runnableHandler, subscribeRegistrations } from "./commandHandlers";
import type { CommandId } from "./commands";
import { DEFAULT_KEYBINDINGS, type Keybinding } from "./defaultKeybindings";

/**
 * macOS のメニューに置く操作。並びと語は `src-tauri/src/app_menu.rs` の `LAYOUT` が持ち、
 * この一覧と同じ並びであることは `api/__tests__/appMenuWire.ratchet.test.ts` が見る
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
 * 無ければ、その操作のキーの並びから出せる最初の1つ
 */
export function menuAccelerators(
  bindings: readonly Keybinding[],
): Record<MenuCommand, string | null> {
  const entries = APP_MENU_COMMANDS.map((command) => {
    const menuKey = DEFAULT_KEYBINDINGS.find((row) => row.command === command)?.macosMenu;
    const fixed = menuKey ? parseKeySequence(menuKey, "macos") : null;
    const sequences = fixed
      ? [fixed]
      : bindings.filter((b) => b.command === command).map((b) => b.sequence);
    return [command, menuAcceleratorOf(sequences)] as const;
  });
  return Object.fromEntries(entries) as Record<MenuCommand, string | null>;
}

/**
 * 操作の項目のいまの状態。押せるかは、キーを受けたときと同じ判定（`runnableHandler`）で決める。
 * 手が置かれていないか、受ける場所が効いていない（モーダルが開いている）か、できない状態なら灰色
 */
function commandItemStates(accelerators: Record<MenuCommand, string | null>): CommandItemState[] {
  return APP_MENU_COMMANDS.map((id) => {
    const handler = runnableHandler(id, document.activeElement);
    return {
      id,
      enabled: handler !== null,
      accelerator: accelerators[id],
      text: handler?.menuLabel?.() ?? null,
    };
  });
}

/** 項目を押したとき。キーを受けたときと同じく、変換中とできない状態では何もしない */
function runFromMenu(id: string, composing: boolean): void {
  if (!isMenuCommand(id)) {
    console.error("[appMenu] メニューに無い操作の項目が押された:", id);
    return;
  }
  if (composing) return;
  runnableHandler(id, document.activeElement)?.run({ repeat: false });
}

/**
 * macOS のメニューの操作の項目を、ページの操作に繋ぐ。返す関数で外す。
 *
 * 項目の灰色は、ページの DOM が変わるか手が置かれ外れるたびに、1フレームにまとめて計算し直し、変わったときだけ送る。
 * Tauri はメニューを開いた出来事を出さないので、開く前に問い合わせることはできない。
 * モーダルの開閉とボタンの押せる・押せないは DOM に出る。外すときは全部を灰色に戻す（ページが受けられなくなるため）
 */
export function connectAppMenu(
  bindings: readonly Keybinding[],
  isComposing: () => boolean,
): () => void {
  const accelerators = menuAccelerators(bindings);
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
    send(commandItemStates(accelerators));
  };

  const schedule = () => {
    frame ??= requestAnimationFrame(sync);
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { subtree: true, childList: true, attributes: true });
  const unsubscribe = subscribeRegistrations(schedule);
  sync();

  const unlisten = listenAppMenuCommand((id) => runFromMenu(id, isComposing())).catch(
    (error: unknown) => {
      console.error("[appMenu] メニューの項目を受けられない:", error);
      return () => {};
    },
  );

  return () => {
    observer.disconnect();
    unsubscribe();
    if (frame !== null) cancelAnimationFrame(frame);
    void unlisten.then((stop) => stop());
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
