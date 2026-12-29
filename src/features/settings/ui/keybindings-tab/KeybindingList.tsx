import type { CommandId, RecordingTarget } from "@/entities/keybinding";
import type { VisibleKeybindings } from "@/features/settings/lib/keybindingFilter";
import { CommandLine, FixedLine } from "@/features/settings/ui/keybindings-tab/KeybindingLine";
import { useScrollMore } from "@/shared/lib/useScrollMore";
import type { Platform } from "@/shared/lib/platform";
import Spinner from "@/shared/ui/Spinner";

type Props = {
  /** 読み込んでいない間は `null` */
  visible: VisibleKeybindings | null;
  editable: boolean;
  platform: Platform;
  onRecord: (target: RecordingTarget) => void;
  onReset: (command: CommandId) => void;
};

export function KeybindingList({ visible, editable, platform, onRecord, onReset }: Props) {
  const listRef = useScrollMore<HTMLDivElement>();

  return (
    <div className="kbTab__list" ref={listRef}>
      {!visible && (
        <div className="kbTab__empty">
          <Spinner label="キーの割り当てを読み込み中…" />
        </div>
      )}
      {visible?.empty && <p className="kbTab__empty">{visible.empty}</p>}

      {visible?.groups.map((group) => (
        <section key={group.scope} aria-label={group.name}>
          <h3 className="kbTab__group">{group.name}</h3>
          {group.rows.map((row) => (
            <CommandLine
              key={row.command}
              row={row}
              editable={editable}
              platform={platform}
              onChange={(from) => onRecord({ mode: "change", command: row.command, from })}
              onAdd={() => onRecord({ mode: "add", command: row.command })}
              onReset={() => onReset(row.command)}
            />
          ))}
        </section>
      ))}

      {visible && visible.fixed.length > 0 && (
        <section aria-label="固定のキー">
          <h3 className="kbTab__group">
            固定のキー
            <span className="kbTab__groupNote">アプリの標準の動きなので変更できません。</span>
          </h3>
          {visible.fixed.map((row) => (
            <FixedLine key={row.name} row={row} />
          ))}
        </section>
      )}
    </div>
  );
}
