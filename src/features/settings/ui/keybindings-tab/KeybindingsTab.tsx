import { useCallback, useMemo, useRef, useState } from "react";
import {
  COMMANDS,
  canEditKeybindings,
  defaultKeybindingsFor,
  editKeybindingsFile,
  keyLabel,
  keybindingList,
  keybindingsFileNotices,
  useResolvedKeybindings,
  type CommandId,
  type RecordedKeys,
  type RecordingTarget,
} from "@/entities/keybinding";
import {
  visibleKeybindings,
  type KeybindingSearch,
} from "@/features/settings/lib/keybindingFilter";
import { removeRetiredKeybindings } from "@/features/settings/model/removeRetiredKeybindings";
import { useKeybindingsTabFocus } from "@/features/settings/model/useKeybindingsTabFocus";
import { useOpenKeybindingsFolder } from "@/features/settings/model/useOpenKeybindingsFolder";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { useScrollMore } from "@/shared/lib/useScrollMore";
import Button from "@/shared/ui/Button/Button";
import InlineNotice from "@/shared/ui/notification/InlineNotice";
import SCheckbox from "@/features/settings/ui/kit/SCheckbox";
import SInput from "@/features/settings/ui/kit/SInput";
import { CommandLine, LockedKey } from "@/features/settings/ui/keybindings-tab/KeybindingLine";
import { KeySearchField } from "@/features/settings/ui/keybindings-tab/KeySearchField";
import {
  RecordKeyDialog,
  WRITE_FAILED_TEXT,
} from "@/features/settings/ui/keybindings-tab/RecordKeyDialog";
import { ResetAllDialog } from "@/features/settings/ui/keybindings-tab/ResetAllDialog";
import Spinner from "@/shared/ui/Spinner";
import "@/features/settings/ui/keybindings-tab/KeybindingsTab.scss";
import { currentPlatform } from "@/shared/lib/platform";

/** 最初の文（句点を除く）と残りに分ける。通知の題と本文にする */
function splitFirstSentence(text: string): [string, string] {
  const end = text.indexOf("。");
  return [text.slice(0, end), text.slice(end + 1)];
}

const EMPTY_SEARCH: KeybindingSearch = { kind: "text", text: "" };

/**
 * 設定の「キーの割り当て」タブ（仕様の `docs/spec/features/keybindings.md` の「設定の画面」）。
 * 割り当てを読み終えるまでは一覧の所に読んでいることを出し、検索と押すものを押せなくする
 */
export default function KeybindingsTab() {
  const resolved = useResolvedKeybindings();
  const platform = currentPlatform();
  const openFolder = useOpenKeybindingsFolder();
  const { notify } = useNotify();

  const [search, setSearch] = useState<KeybindingSearch>(EMPTY_SEARCH);
  const [keySearching, setKeySearching] = useState(false);
  const [changedOnly, setChangedOnly] = useState(false);
  const [recording, setRecording] = useState<RecordingTarget | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const listRef = useScrollMore<HTMLDivElement>();
  const focusAfter = useKeybindingsTabFocus(root);

  const list = useMemo(
    () => resolved && keybindingList(resolved.bindings, defaultKeybindingsFor(platform), platform),
    [resolved, platform],
  );
  const loading = list === null;
  const editable = resolved !== null && canEditKeybindings(resolved.file);
  const notices = resolved ? keybindingsFileNotices(resolved.file) : [];
  const noticeActions = { openLocation: openFolder, removeRetired: removeRetiredKeybindings };
  const changedCount = list
    ? list.groups.flatMap((g) => g.rows).filter((r) => r.changed).length
    : 0;
  const scopeNameOf = (command: CommandId) =>
    list?.groups.find((g) => g.scope === COMMANDS[command].scope)?.name ?? "";

  const onKeySearched = useCallback(
    (recorded: RecordedKeys) => setSearch({ kind: "key", recorded }),
    [],
  );

  const endKeySearch = () => {
    setKeySearching(false);
    focusAfter({ kind: "search" });
  };
  const closeRecording = () => {
    if (recording) focusAfter({ kind: "row", command: recording.command });
    setRecording(null);
  };
  const closeResetAll = () => {
    focusAfter({ kind: "search" });
    setConfirmingReset(false);
  };

  const resetRow = async (command: CommandId) => {
    const result = await editKeybindingsFile({ kind: "reset", command });
    focusAfter({ kind: "row", command });
    if (result.kind === "saved") {
      for (const taken of result.takenBack) {
        notify({
          tier: "info",
          presentation: "toast",
          autoDismiss: true,
          title: `「${COMMANDS[taken.command].name}」から ${keyLabel(taken.sequence, platform)} を削除しました`,
        });
      }
    } else if (result.kind === "failed") {
      const [title, body] = splitFirstSentence(WRITE_FAILED_TEXT);
      notify({ tier: "danger", presentation: "banner", title, body, actions: [openFolder] });
    }
  };

  const searchText =
    search.kind === "text"
      ? search.text
      : search.recorded.kind === "keys"
        ? keyLabel(search.recorded.sequence, platform)
        : "";
  const visible =
    list && visibleKeybindings(list.groups, list.fixed, search, changedOnly, platform);

  return (
    <div className="kbTab" ref={root}>
      <p className="kbTab__lead">操作ごとのキーを変更します。変更はファイルに保存されます。</p>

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

      <div className="kbTab__tools">
        {keySearching ? (
          <KeySearchField platform={platform} onRecorded={onKeySearched} onEnd={endKeySearch} />
        ) : (
          <SInput
            type="search"
            aria-label="操作の名前かキーで検索"
            data-search-field
            placeholder="操作の名前かキーで検索"
            value={searchText}
            disabled={loading}
            onChange={(e) => setSearch({ kind: "text", text: e.target.value })}
          />
        )}
        <Button
          size="sm"
          aria-pressed={keySearching}
          disabled={loading}
          onClick={() => setKeySearching((on) => !on)}
        >
          キーで検索
        </Button>
        <SCheckbox
          checked={changedOnly}
          disabled={loading}
          onChange={(e) => setChangedOnly(e.target.checked)}
        >
          変更したものだけ
        </SCheckbox>
      </div>

      <div className="kbTab__list" ref={listRef}>
        {!visible ? (
          <div className="kbTab__empty">
            <Spinner label="キーの割り当てを読み込み中…" />
          </div>
        ) : visible.empty ? (
          <p className="kbTab__empty">{visible.empty}</p>
        ) : (
          <>
            {visible.groups.map((group) => (
              <section key={group.scope} aria-label={group.name}>
                <h3 className="kbTab__group">{group.name}</h3>
                {group.rows.map((row) => (
                  <CommandLine
                    key={row.command}
                    row={row}
                    editable={editable}
                    platform={platform}
                    onChange={(from) =>
                      setRecording({ mode: "change", command: row.command, from })
                    }
                    onAdd={() => setRecording({ mode: "add", command: row.command })}
                    onReset={() => void resetRow(row.command)}
                  />
                ))}
              </section>
            ))}
            {visible.fixed.length > 0 && (
              <section aria-label="固定のキー">
                <h3 className="kbTab__group">
                  固定のキー
                  <span className="kbTab__groupNote">アプリの標準の動きなので変更できません。</span>
                </h3>
                {visible.fixed.map((row) => (
                  <div key={row.name} className="kbTab__row">
                    <span className="kbTab__name">{row.name}</span>
                    <span className="kbTab__keys">
                      {row.keysText ? (
                        <span className="kbTab__keysText">{row.keysText}</span>
                      ) : (
                        row.keys.map((k) => <LockedKey key={k.label} label={k.label} />)
                      )}
                    </span>
                    <span />
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </div>

      <div className="kbTab__foot">
        <Button size="sm" disabled={loading} onClick={() => void openFolder.run()}>
          ファイルの場所を開く
        </Button>
        <Button
          size="sm"
          disabled={!editable || changedCount === 0}
          onClick={() => setConfirmingReset(true)}
        >
          すべて初期値に戻す
        </Button>
      </div>

      {recording && resolved && (
        <RecordKeyDialog
          target={recording}
          scopeName={scopeNameOf(recording.command)}
          bindings={resolved.bindings}
          editable={editable}
          platform={platform}
          onClose={closeRecording}
        />
      )}
      {confirmingReset && <ResetAllDialog changedCount={changedCount} onClose={closeResetAll} />}
    </div>
  );
}
