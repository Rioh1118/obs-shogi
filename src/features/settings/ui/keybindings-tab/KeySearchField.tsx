import { useEffect, useRef, type KeyboardEvent } from "react";
import { keyLabel, useKeyRecorder, type RecordedKeys } from "@/entities/keybinding";
import { isUnmodified } from "@/shared/lib/keyEvent";
import type { Platform } from "@/shared/lib/platform";

type Props = {
  platform: Platform;
  onRecorded: (recorded: RecordedKeys) => void;
  /** Esc を押した。「キーで検索」を終える */
  onEnd: () => void;
};

/**
 * 「キーで検索」の間だけ、検索の欄の代わりに置く欄。記録の欄と同じ受け方で押したキーを受ける
 * （仕様の「設定の画面」の「タブ」）。Enter も検索のキーとして受ける（判断ログの「キーで検索」の Enter）。
 *
 * 文字の欄と分けたのは、外したときに `useKeyRecorder` の数え方から確かに抜けるため。
 * 同じ欄のまま切り替えると、フォーカスが残っている間は割り当てが止まったままになる
 */
export function KeySearchField({ platform, onRecorded, onEnd }: Props) {
  const { recorded, fieldProps } = useKeyRecorder();
  const field = useRef<HTMLDivElement>(null);

  useEffect(() => {
    field.current?.focus();
  }, []);

  useEffect(() => {
    onRecorded(recorded);
  }, [recorded, onRecorded]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // 設定のモーダルを閉じずに「キーで検索」だけを終える
    if (event.key === "Escape" && isUnmodified(event)) {
      event.preventDefault();
      onEnd();
      return;
    }
    fieldProps.onKeyDown(event);
  };

  return (
    <div
      ref={field}
      tabIndex={0}
      role="textbox"
      aria-readonly="true"
      aria-label="押したキーで検索"
      data-search-field
      className="sui-input kbTab__keySearch"
      {...fieldProps}
      onKeyDown={onKeyDown}
    >
      {recorded.kind === "keys" ? (
        keyLabel(recorded.sequence, platform)
      ) : (
        <span className="kbTab__placeholder">キーを押してください</span>
      )}
    </div>
  );
}
