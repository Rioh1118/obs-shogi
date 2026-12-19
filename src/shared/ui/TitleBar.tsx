import { Copy, Maximize2, Minimize2, Minus, Square, X, type LucideIcon } from "lucide-react";
import { useEffect, useState, type Ref } from "react";
import { watchMaximized } from "@/shared/api/window/appWindow";
import { useIsModalOpen } from "@/shared/lib/openModals";
import { useWindowActions, type WindowAction } from "@/shared/lib/useWindowActions";
import { windowControlsKind, type WindowControlsKind } from "@/shared/ui/windowControls";
import "@/shared/ui/TitleBar.scss";

type WindowButton = "close" | "minimize" | "maximize";

/** ボタンの名前。見える文言が無いので、読み上げとボタンの説明の両方に使う */
const BUTTON_NAMES: Record<WindowButton, string> = {
  close: "ウィンドウを閉じる",
  minimize: "ウィンドウを最小化",
  maximize: "ウィンドウを最大化",
};

/** 最大化している間の、最大化のボタンの名前。押すと元の大きさに戻るので、その働きで呼ぶ */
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

/** ウィンドウが最大化しているか。聞けないあいだ（Tauri の外、聞く前）は偽 */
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
  /** 画面が見出しを描く所（`TitleBarContent`） */
  slotRef?: Ref<HTMLDivElement>;
  /** ボタンと同じ働きの操作のキー（画面に出す形）。あるボタンにだけ「名前（キー）」の説明を出す */
  keys?: Partial<Record<WindowButton, string | null>>;
};

/**
 * ウィンドウを動かす帯。操作のボタンと、画面が見出しを描く所を持つ。
 *
 * ボタンは macOS では左端の丸、Windows・Linux では右端の平たいボタン（`windowControlsKind`）。
 * `deep` なので、見出しの文字の上でもウィンドウを動かせる。ボタンの上では動かない。
 */
function TitleBar({ slotRef, keys = {} }: Props) {
  const kind = windowControlsKind();
  const { order, icons, restoreIcon } = LAYOUTS[kind];
  const maximized = useWindowMaximized();
  const actions = useWindowActions();
  const behindModal = useIsModalOpen();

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
      />
      {kind === "flat" && buttons}
    </div>
  );
}

export default TitleBar;
