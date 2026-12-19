import {
  PendingKeys,
  useKeybindingReceiver,
  useKeybindingsFileLoader,
} from "@/entities/keybinding";
import { CloseGuard, useWindowCommands } from "@/features/app-window";
import { useGuideCommand } from "@/features/settings/model/useGuideCommand";
import { KeybindingsFileBridge } from "@/app/providers/bridges/KeybindingsFileBridge";

/**
 * 起動した時からアプリ全体で動くもの。キーとメニューの項目の受け取り、ウィンドウの操作、ガイド、
 * 閉じる前の確認、キーの割り当てのファイルの読み込みとその知らせ
 */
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
