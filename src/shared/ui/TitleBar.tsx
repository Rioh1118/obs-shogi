import { Copy, Maximize2, Minimize2, Minus, Square, X, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode, type Ref } from "react";
import { watchMaximized } from "@/shared/api/window/appWindow";
import { useIsModalOpen, useIsTitleBarHeld } from "@/shared/lib/openModals";
import { useWindowActions, type WindowAction } from "@/shared/lib/useWindowActions";
import { windowControlsKind, type WindowControlsKind } from "@/shared/ui/windowControls";
import "@/shared/ui/TitleBar.scss";

type WindowButton = "close" | "minimize" | "maximize";

const BUTTON_NAMES: Record<WindowButton, string> = {
  close: "ウィンドウを閉じる",
  minimize: "ウィンドウを最小化",
  maximize: "ウィンドウを最大化",
};

const RESTORE_NAME = "ウィンドウを元のサイズに戻す";

const BUTTON_ACTIONS: Record<WindowButton, WindowAction> = {
  close: "close",
  minimize: "minimize",
  maximize: "toggleMaximize",
};

const LAYOUTS: Record<
  WindowControlsKind,
  { order: WindowButton[]; icons: Record<WindowButton, LucideIcon>; restoreIcon: LucideIcon }
> = {
  dots: {
    order: ["close", "minimize", "maximize"],
    icons: { close: X, minimize: Minus, maximize: Maximize2 },
    restoreIcon: Minimize2,
  },
  flat: {
    order: ["minimize", "maximize", "close"],
    icons: { close: X, minimize: Minus, maximize: Square },
    restoreIcon: Copy,
  },
};

function useWindowMaximized(): boolean {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let active = true;
    const unlisten = watchMaximized((next) => {
      if (active) setMaximized(next);
    }).catch((error: unknown) => {
      console.error("[TitleBar] 最大化の状態を聞けない:", error);
      return () => {};
    });
    return () => {
      active = false;
      void unlisten.then((stop) => stop());
    };
  }, []);

  return maximized;
}

type Props = {
  /** `TitleBarContent` の内容を表示する要素の ref */
  slotRef?: Ref<HTMLDivElement>;
  /** `TitleBarContent` を使用しない画面で、タイトルバーに表示する内容 */
  children?: ReactNode;
  /** ボタンと同じ操作に割り当てたキー。ボタンの説明に表示する */
  keys?: Partial<Record<WindowButton, string | null>>;
};

function TitleBar({ slotRef, children, keys = {} }: Props) {
  const kind = windowControlsKind();
  const { order, icons, restoreIcon } = LAYOUTS[kind];
  const maximized = useWindowMaximized();
  const actions = useWindowActions();
  const behindModal = useIsModalOpen();
  const isHeld = useIsTitleBarHeld();

  const buttons = (
    <div className="titlebar__buttons" data-tauri-drag-region="false">
      {order.map((button) => {
        const restores = button === "maximize" && maximized;
        const Icon = restores ? restoreIcon : icons[button];
        const name = restores ? RESTORE_NAME : BUTTON_NAMES[button];
        return (
          <button
            key={button}
            type="button"
            className={button}
            aria-label={name}
            title={keys[button] ? `${name}（${keys[button]}）` : undefined}
            onClick={actions[BUTTON_ACTIONS[button]]}
          >
            <Icon aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );

  return (
    <div className={`titlebar titlebar--${kind}`} data-tauri-drag-region="deep">
      {kind === "dots" && buttons}
      <div
        className={behindModal ? "titlebar__slot titlebar__slot--behind-modal" : "titlebar__slot"}
        ref={slotRef}
        inert={isHeld}
      >
        {children}
      </div>
      {kind === "flat" && buttons}
    </div>
  );
}

export default TitleBar;
