import { Minus, Maximize2, X } from "lucide-react";
import type { Ref } from "react";
import { closeWindow, minimizeWindow, toggleMaximizeWindow } from "@/shared/api/window/appWindow";
import "./TitleBar.scss";

type WindowButton = "close" | "minimize" | "maximize";

/** ボタンの名前。見える文言が無いので、読み上げとボタンの説明の両方に使う */
const BUTTON_NAMES: Record<WindowButton, string> = {
  close: "ウィンドウを閉じる",
  minimize: "ウィンドウを最小化",
  maximize: "ウィンドウを最大化",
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
 * `deep` なので、見出しの文字の上でもウィンドウを動かせる。ボタンの上では動かない。
 */
function TitleBar({ slotRef, keys = {} }: Props) {
  const label = (button: WindowButton) => ({
    "aria-label": BUTTON_NAMES[button],
    title: keys[button] ? `${BUTTON_NAMES[button]}（${keys[button]}）` : undefined,
  });

  return (
    <div className="titlebar" data-tauri-drag-region="deep">
      {/* ボタン領域（ドラッグ無効） */}
      <div className="titlebar__buttons" data-tauri-drag-region="false">
        <button
          type="button"
          className="close"
          {...label("close")}
          onClick={() => void closeWindow()}
        >
          <X size={12} strokeWidth={3} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="minimize"
          {...label("minimize")}
          onClick={() => void minimizeWindow()}
        >
          <Minus size={12} strokeWidth={3} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="maximize"
          {...label("maximize")}
          onClick={() => void toggleMaximizeWindow()}
        >
          <Maximize2 size={12} strokeWidth={3} aria-hidden="true" />
        </button>
      </div>

      <div className="titlebar__slot" ref={slotRef} />
    </div>
  );
}

export default TitleBar;
