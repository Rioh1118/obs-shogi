import { useState } from "react";
import {
  COMMANDS,
  editKeybindingsFile,
  keyLabel,
  recordingVerdict,
  useKeyRecorder,
  type Keybinding,
  type RecordingTarget,
} from "@/entities/keybinding";
import Button from "@/shared/ui/Button/Button";
import { Key } from "@/shared/ui/key/Key";
import Modal from "@/shared/ui/Modal";
import ModalFoot from "@/shared/ui/ModalFoot";
import ModalHead from "@/shared/ui/ModalHead";
import "@/features/settings/ui/keybindings-tab/RecordKeyDialog.scss";
import type { Platform } from "@/shared/lib/platform";

/** 失敗の文の正本は仕様の「失敗の見せ方」の「書けないときと、フォルダを開けないとき」の表 */
export const WRITE_FAILED_TEXT =
  "ファイルに書けなかったので、キーは変わっていません。ファイルの権限を確認してから、もう一度試してください。";
const BLOCKED_TEXT =
  "キーの割り当てのファイルが読めなくなったので、いまは変更できません。ファイルを直してから、もう一度開いてください。";

type Props = {
  target: RecordingTarget;
  scopeName: string;
  bindings: readonly Keybinding[];
  /** ファイルが編集を止める状態でない */
  editable: boolean;
  platform: Platform;
  onClose: () => void;
};

/**
 * キーを記録するダイアログ（仕様の「設定の画面」の「キーを記録するダイアログ」）。
 * 設定のモーダルの上に重ね、Esc ではこれだけが閉じる
 */
export function RecordKeyDialog({
  target,
  scopeName,
  bindings,
  editable,
  platform,
  onClose,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [writeFailed, setWriteFailed] = useState(false);
  const { name } = COMMANDS[target.command];
  const title = target.mode === "change" ? "キーを変更" : "キーを追加";

  const write = async (intent: Parameters<typeof editKeybindingsFile>[0]) => {
    if (busy || !editable) return;
    setBusy(true);
    setWriteFailed(false);
    const result = await editKeybindingsFile(intent);
    setBusy(false);
    if (result.kind === "saved") onClose();
    else if (result.kind === "failed") setWriteFailed(true);
    // 編集を止める状態なら、読み直した結果で `editable` が下がり、欄の下に出る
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
    <Modal onClose={onClose} label={title} size="sm" scroll="none">
      <div className="recordKey">
        <ModalHead title={title} description={`${name} ・ ${scopeName}`} />
        <div className="recordKey__body">
          {target.mode === "change" && (
            <p className="recordKey__now">
              いまのキー: <Key>{keyLabel(target.from, platform)}</Key>
            </p>
          )}
          <div
            className="recordKey__field"
            tabIndex={0}
            role="textbox"
            aria-readonly="true"
            aria-label="押したキー"
            aria-describedby="record-key-notice"
            data-initial-focus
            {...fieldProps}
          >
            {recorded.kind === "keys" && <Key>{keyLabel(recorded.sequence, platform)}</Key>}
          </div>
          <p id="record-key-notice" className="recordKey__notice">
            {verdict.notice}
          </p>
          {/* 領域は常設する。中身と同時に入れると VoiceOver が読まない（`ConfirmDialog` と同じ） */}
          <div className="recordKey__alert" role="alert">
            {!editable ? BLOCKED_TEXT : writeFailed ? WRITE_FAILED_TEXT : null}
          </div>
        </div>
        <ModalFoot
          start={
            target.mode === "change" && (
              <Button
                onClick={() =>
                  void write({ kind: "remove", command: target.command, sequence: target.from })
                }
                disabled={!editable || busy}
              >
                削除
              </Button>
            )
          }
        >
          <Button onClick={onClose}>キャンセル</Button>
          <Button
            tone="primary"
            onClick={commit}
            disabled={!editable || verdict.primary === "disabled"}
            isLoading={busy}
          >
            {primaryLabel}
          </Button>
        </ModalFoot>
      </div>
    </Modal>
  );
}
