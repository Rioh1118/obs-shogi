import { useCommandHandlers } from "@/entities/keybinding";
import { useOpenOfficialSite } from "@/features/settings/model/useOpenOfficialSite";

/** 使い方のページをブラウザで開く操作 `guide.open` を、割り当ての範囲 `app` に登録する。 */
export function useGuideCommand(): void {
  const openOfficialSite = useOpenOfficialSite();
  useCommandHandlers("app", { "guide.open": { run: () => openOfficialSite("guide") } });
}
