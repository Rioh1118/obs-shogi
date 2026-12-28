import { useEffect, useRef, type KeyboardEvent } from "react";
import { keyLabel, useKeyRecorder, type RecordedKeys } from "@/entities/keybinding";
import { isUnmodified } from "@/shared/lib/keyEvent";
import type { Platform } from "@/shared/lib/platform";

type Props = {
  platform: Platform;
  onRecorded: (recorded: RecordedKeys) => void;
  onEnd: () => void;
};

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
