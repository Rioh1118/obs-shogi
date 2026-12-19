import { useCommandHandlers } from "@/entities/keybinding";
import { useOpenOfficialSite } from "@/features/settings/model/useOpenOfficialSite";

/**
 * 「ガイドを開く」を、アプリ全体に置く。働きはヘッダの「ガイド」と同じで、公式サイトのガイドをブラウザで開く。
 *
 * 作業画面の外（起動の画面、作業画面が描けずにエラーの境界が受けている間）でも効くように、
 * ヘッダでなくルートの外側で使う。**ページのルートで1回だけ使う。**
 */
export function useGuideCommand(): void {
  const openOfficialSite = useOpenOfficialSite();
  useCommandHandlers("app", { "guide.open": { run: () => openOfficialSite("guide") } });
}
