import { useEffect, useRef } from "react";
import { keybindingsFileNotices, useResolvedKeybindings } from "@/entities/keybinding";
import { removeRetiredKeybindings } from "@/features/settings/model/removeRetiredKeybindings";
import { useOpenKeybindingsFolder } from "@/features/settings/model/useOpenKeybindingsFolder";
import { useNotify } from "@/shared/lib/notification/useNotifications";

/**
 * 上の帯の `dismissKey`。帯は押すものごとに1つで、2つまで並ぶ。ファイルの問題の帯（「ファイルの場所を開く」）は
 * 読めなかったときの知らせか「一部の件が読めない」のどちらか1つ、消した操作の帯（「ファイルから削除」）は1つ
 */
const BANDS = [
  { action: "openLocation", dismissKey: "keybindings-file-notice" },
  { action: "removeRetired", dismissKey: "keybindings-retired-notice" },
] as const;

/**
 * キーの割り当てのファイルの状態を、上の帯で利用者へ届ける（仕様の「失敗の見せ方」）。
 *
 * 出すのは、起動のときと、読み直してファイルの中身が変わり、帯に出す状態になったとき。帯ごとに、前に出した
 * 文と同じなら出し直さない。もう一方の帯の「ファイルから削除」やタブでの書き換えでファイルが変わっても、
 * 閉じた帯は戻らない。帯は自分で消えない。帯に出さない状態になったら帯を引っ込め、次にその状態になったら出す
 */
export function KeybindingsFileBridge() {
  const resolved = useResolvedKeybindings();
  const { notify, dismissByKey } = useNotify();
  const file = resolved?.file;

  const openFileLocation = useOpenKeybindingsFolder();
  /** 帯ごとに、いま出している文（題と本文）。閉じても残し、帯の状態でなくなったら消す */
  const shown = useRef(new Map<string, string>());

  useEffect(() => {
    if (!file) return;
    const notices = keybindingsFileNotices(file).filter((notice) => notice.inBand);
    const actions = { openLocation: openFileLocation, removeRetired: removeRetiredKeybindings };
    for (const { action, dismissKey } of BANDS) {
      const band = notices.find((notice) => notice.action === action);
      if (!band) {
        shown.current.delete(dismissKey);
        dismissByKey(dismissKey);
        continue;
      }
      const text = `${band.title}\n${band.body}`;
      if (shown.current.get(dismissKey) === text) continue;
      shown.current.set(dismissKey, text);
      notify({
        tier: band.tier,
        presentation: "banner",
        dismissKey,
        title: band.title,
        body: band.body,
        actions: [actions[action]],
      });
    }
  }, [file, notify, dismissByKey, openFileLocation]);

  return null;
}
