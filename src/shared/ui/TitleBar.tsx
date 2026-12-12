import { Maximize2, Minus, Square, X, type LucideIcon } from "lucide-react";
import type { Ref } from "react";
import { closeWindow, minimizeWindow, toggleMaximizeWindow } from "@/shared/api/window/appWindow";
import { windowControlsKind, type WindowControlsKind } from "./windowControls";
import "./TitleBar.scss";

type WindowButton = "close" | "minimize" | "maximize";

/** ボタンの名前。見える文言が無いので、読み上げとボタンの説明の両方に使う */
const BUTTON_NAMES: Record<WindowButton, string> = {
  close: "ウィンドウを閉じる",
  minimize: "ウィンドウを最小化",
  maximize: "ウィンドウを最大化",
};

const BUTTON_ACTIONS: Record<WindowButton, () => Promise<void>> = {
  close: closeWindow,
  minimize: minimizeWindow,
  maximize: toggleMaximizeWindow,
};

const LAYOUTS: Record<
  WindowControlsKind,
  { order: WindowButton[]; icons: Record<WindowButton, LucideIcon> }
> = {
  dots: {
    order: ["close", "minimize", "maximize"],
    icons: { close: X, minimize: Minus, maximize: Maximize2 },
  },
  flat: {
    order: ["minimize", "maximize", "close"],
    icons: { close: X, minimize: Minus, maximize: Square },
  },
};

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
  const { order, icons } = LAYOUTS[kind];

  const buttons = (
    <div className="titlebar__buttons" data-tauri-drag-region="false">
      {order.map((button) => {
        const Icon = icons[button];
        return (
          <button
            key={button}
            type="button"
            className={button}
            aria-label={BUTTON_NAMES[button]}
            title={keys[button] ? `${BUTTON_NAMES[button]}（${keys[button]}）` : undefined}
            onClick={() => void BUTTON_ACTIONS[button]()}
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
      <div className="titlebar__slot" ref={slotRef} />
      {kind === "flat" && buttons}
    </div>
  );
}

export default TitleBar;
