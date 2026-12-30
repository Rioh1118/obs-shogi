import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  COMMANDS,
  editKeybindingsFile,
  keyLabel,
  recordingVerdict,
  useKeyRecorder,
  type Keybinding,
  type RecordingTarget,
} from "@/entities/keybinding";
import { WRITE_FAILURE_TEXT } from "@/features/settings/lib/keybindingWriteFailure";
import Button from "@/shared/ui/Button/Button";
import { Key } from "@/shared/ui/key/Key";
import { isUnmodified } from "@/shared/lib/keyEvent";
import "@/features/settings/ui/keybindings-tab/RecordKey.scss";
import type { Platform } from "@/shared/lib/platform";

const BLOCKED_TEXT =
  "キーの割り当てのファイルが読めなくなったので、いまは変更できません。ファイルを直してから、もう一度開いてください。";

type Props = {
  target: RecordingTarget;
  bindings: readonly Keybinding[];
  editable: boolean;
  platform: Platform;
  onClose: () => void;
};

/** 操作の行の下に表示する、キーの記録。フォーカスを受け取り、押したキーを表示する。 */
export function RecordKeyRow({ target, bindings, editable, platform, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [writeFailed, setWriteFailed] = useState(false);
  const { name } = COMMANDS[target.command];
  const fieldRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fieldRef.current?.focus();
    rowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, []);

  const closeOnEscape = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented || !isUnmodified(e)) return;
    e.preventDefault();
    onClose();
  };

  const write = async (intent: Parameters<typeof editKeybindingsFile>[0]) => {
    if (busy || !editable) return;
    setBusy(true);
    setWriteFailed(false);
    const result = await editKeybindingsFile(intent);
    setBusy(false);
    if (result.kind === "saved") onClose();
    else if (result.kind === "failed") setWriteFailed(true);
  };

  const commit = () => {
    if (verdict.primary === "disabled" || recorded.kind !== "keys") return;
    void write(
      target.mode === "change"
        ? { kind: "change", command: target.command, from: target.from, to: recorded.sequence }
        : { kind: "add", command: target.command, sequence: recorded.sequence },
    );
  };

  const { recorded, fieldProps } = useKeyRecorder({ onEnter: commit });
  const verdict = recordingVerdict(recorded, target, bindings, platform);
  const primaryLabel =
    verdict.primary === "replace" ? "置き換える" : target.mode === "change" ? "変更" : "追加";

  return (
    <div
      ref={rowRef}
      className="recordKey"
      role="group"
      aria-label={`「${name}」の新しいキー`}
      onKeyDown={closeOnEscape}
    >
      <div className="recordKey__line">
        <span>「{name}」の新しいキー</span>
        <div
          ref={fieldRef}
          className="recordKey__field"
          tabIndex={0}
          role="textbox"
          aria-readonly="true"
          aria-label="押したキー"
          aria-describedby="record-key-notice"
          {...fieldProps}
        >
          {recorded.kind === "keys" && <Key>{keyLabel(recorded.sequence, platform)}</Key>}
        </div>
        <p
          id="record-key-notice"
          className={
            verdict.primary === "replace"
              ? "recordKey__notice recordKey__notice--conflict"
              : "recordKey__notice"
          }
        >
          {verdict.notice}
        </p>
        <div className="recordKey__actions">
          {target.mode === "change" && (
            <Button
              size="sm"
              aria-label={`${keyLabel(target.from, platform)} を削除`}
              onClick={() =>
                void write({ kind: "remove", command: target.command, sequence: target.from })
              }
              disabled={!editable || busy}
            >
              このキーを削除
            </Button>
          )}
          <Button size="sm" onClick={onClose}>
            キャンセル
          </Button>
          <Button
            tone="primary"
            size="sm"
            onClick={commit}
            disabled={!editable || verdict.primary === "disabled"}
            isLoading={busy}
          >
            {primaryLabel}
          </Button>
        </div>
      </div>
      {/* VoiceOver は、文と同時に追加した `role="alert"` の要素を読み上げないので、要素を常に配置する。 */}
      <div className="recordKey__alert" role="alert">
        {!editable ? BLOCKED_TEXT : writeFailed ? WRITE_FAILURE_TEXT : null}
      </div>
    </div>
  );
}
