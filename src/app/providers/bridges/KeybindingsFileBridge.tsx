import { useEffect, useMemo } from "react";
import {
  keybindingsFileNotices,
  keybindingsFilePath,
  useResolvedKeybindings,
} from "@/entities/keybinding";
import { revealFailureNotice } from "@/features/settings/lib/aiLibraryNotices";
import { revealInFileManager } from "@/shared/api/shell/revealInFileManager";
import type { NotifyAction } from "@/shared/lib/notification/types";
import { useNotify } from "@/shared/lib/notification/useNotifications";

/** 上の帯の `dismissKey`。読めなかったときの知らせは出ても1つで、読めたときの帯は「一部の件が読めない」だけ */
const KEYBINDINGS_FILE_NOTICE = "keybindings-file-notice";

/**
 * キーの割り当てのファイルの状態を、上の帯で利用者へ届ける（仕様の「失敗の見せ方」）。
 *
 * 出すのは、起動のときと、読み直してファイルの中身が変わり、帯に出す状態になったとき。中身が同じなら
 * 割り当ては作り直されない（`adoptKeybindingsFile`）ので、閉じた帯は戻らない。帯は自分で消えず、
 * 「ファイルの場所を開く」を持つ。帯に出さない状態（新しい版、知らない操作の件）になったら帯を引っ込める
 */
export function KeybindingsFileBridge() {
  const resolved = useResolvedKeybindings();
  const { notify, dismissByKey } = useNotify();
  const file = resolved?.file;

  const openFileLocation = useMemo<NotifyAction>(
    () => ({
      label: "ファイルの場所を開く",
      run: async () => {
        const path = await keybindingsFilePath();
        const revealed = await revealInFileManager(path);
        if (revealed.success) return;
        console.error("[keybindings] 設定のフォルダを開けなかった", path, revealed.error);
        notify(revealFailureNotice("設定のフォルダ", path));
      },
    }),
    [notify],
  );

  useEffect(() => {
    if (!file) return;
    const band = keybindingsFileNotices(file).find((notice) => notice.inBand);
    if (!band) {
      dismissByKey(KEYBINDINGS_FILE_NOTICE);
      return;
    }
    notify({
      tier: band.tier,
      presentation: "banner",
      dismissKey: KEYBINDINGS_FILE_NOTICE,
      title: band.title,
      body: band.body,
      actions: [openFileLocation],
    });
  }, [file, notify, dismissByKey, openFileLocation]);

  return null;
}
