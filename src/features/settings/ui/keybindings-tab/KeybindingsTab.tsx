import { ExternalLink } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import {
  canEditKeybindings,
  defaultKeybindingsFor,
  keybindingList,
  keyLabel,
  keybindingsFileNotices,
  useResolvedKeybindings,
  type RecordingTarget,
} from "@/entities/keybinding";
import {
  visibleKeybindings,
  type KeybindingSearch,
} from "@/features/settings/lib/keybindingFilter";
import { removeRetiredKeybindings } from "@/features/settings/model/removeRetiredKeybindings";
import { useKeybindingsTabFocus } from "@/features/settings/model/useKeybindingsTabFocus";
import { useOpenKeybindingsFolder } from "@/features/settings/model/useOpenKeybindingsFolder";
import { useResetKeybinding } from "@/features/settings/model/useResetKeybinding";
import { KeybindingList } from "@/features/settings/ui/keybindings-tab/KeybindingList";
import { KeybindingTools } from "@/features/settings/ui/keybindings-tab/KeybindingTools";
import { RecordKeyRow } from "@/features/settings/ui/keybindings-tab/RecordKeyRow";
import { ResetAllDialog } from "@/features/settings/ui/keybindings-tab/ResetAllDialog";
import "@/features/settings/ui/keybindings-tab/KeybindingsTab.scss";
import { currentPlatform } from "@/shared/lib/platform";
import Button from "@/shared/ui/Button/Button";
import InlineNotice from "@/shared/ui/notification/InlineNotice";

export default function KeybindingsTab() {
  const resolved = useResolvedKeybindings();
  const platform = currentPlatform();
  const openFolder = useOpenKeybindingsFolder();

  const [search, setSearch] = useState<KeybindingSearch>({ kind: "text", text: "" });
  const [changedOnly, setChangedOnly] = useState(false);
  const [recording, setRecording] = useState<RecordingTarget | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);

  const root = useRef<HTMLDivElement>(null);
  const focusAfter = useKeybindingsTabFocus(root);
  const resetKeybinding = useResetKeybinding({
    platform,
    openFolder,
    onSettled: (command) => focusAfter({ kind: "row", command }),
  });

  const list = useMemo(
    () => resolved && keybindingList(resolved.bindings, defaultKeybindingsFor(platform), platform),
    [resolved, platform],
  );
  const loading = list === null;
  const editable = resolved !== null && canEditKeybindings(resolved.file);
  const notices = resolved ? keybindingsFileNotices(resolved.file) : [];
  const noticeActions = { openLocation: openFolder, removeRetired: removeRetiredKeybindings };
  const changedCount = list?.groups.flatMap((g) => g.rows).filter((r) => r.changed).length ?? 0;

  const openerRef = useRef<HTMLElement | null>(null);
  const openRecording = (next: RecordingTarget) => {
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setRecording(next);
  };
  const closeRecording = () => {
    if (recording) {
      focusAfter({ kind: "row", command: recording.command, opener: openerRef.current });
    }
    setRecording(null);
  };
  const closeResetAll = () => {
    focusAfter({ kind: "search" });
    setConfirmingReset(false);
  };

  return (
    <div className="kbTab" ref={root}>
      {notices.length > 0 && (
        <div className="kbTab__notices">
          {notices.map((notice) => (
            <InlineNotice
              key={notice.title}
              tier={notice.tier}
              title={notice.title}
              body={notice.body}
              actions={notice.action ? [noticeActions[notice.action]] : undefined}
            />
          ))}
        </div>
      )}

      <KeybindingTools
        search={search}
        onSearch={setSearch}
        changedOnly={changedOnly}
        onChangedOnly={setChangedOnly}
        onKeySearchEnd={() => focusAfter({ kind: "search" })}
        disabled={loading}
        platform={platform}
      >
        <Button size="sm" disabled={loading} onClick={() => void openFolder.run()}>
          <ExternalLink size={14} aria-hidden="true" />
          ファイルの場所を開く
        </Button>
        <Button
          size="sm"
          disabled={!editable || changedCount === 0}
          onClick={() => setConfirmingReset(true)}
        >
          すべて初期値に戻す
        </Button>
      </KeybindingTools>

      <KeybindingList
        visible={list && visibleKeybindings(list.groups, list.fixed, search, changedOnly, platform)}
        editable={editable}
        platform={platform}
        onRecord={openRecording}
        onReset={(command) => void resetKeybinding(command)}
        recorder={
          recording &&
          resolved && {
            command: recording.command,
            row: (
              <RecordKeyRow
                key={recording.mode === "change" ? keyLabel(recording.from, platform) : "add"}
                target={recording}
                bindings={resolved.bindings}
                editable={editable}
                platform={platform}
                onClose={closeRecording}
              />
            ),
          }
        }
      />

      {confirmingReset && <ResetAllDialog changedCount={changedCount} onClose={closeResetAll} />}
    </div>
  );
}
