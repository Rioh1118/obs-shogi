import type { CommandId, RecordingTarget } from "@/entities/keybinding";
import type { VisibleKeybindings } from "@/features/settings/lib/keybindingFilter";
import { CommandLine, FixedLine } from "@/features/settings/ui/keybindings-tab/KeybindingLine";
import { Fragment, type ReactNode } from "react";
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
  /** キーを記録している操作と、その行の下に表示する要素。記録していない場合は `null` */
  recorder: { command: CommandId; row: ReactNode } | null;
};

export function KeybindingList({
  visible,
  editable,
  platform,
  onRecord,
  onReset,
  recorder,
}: Props) {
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
            <Fragment key={row.command}>
              <CommandLine
                row={row}
                editable={editable}
                platform={platform}
                onChange={(from) => onRecord({ mode: "change", command: row.command, from })}
                onAdd={() => onRecord({ mode: "add", command: row.command })}
                onReset={() => onReset(row.command)}
              />
              {recorder?.command === row.command && recorder.row}
            </Fragment>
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
