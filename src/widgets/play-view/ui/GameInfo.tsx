import { Fragment, type ReactNode } from "react";
import { useFileTree } from "@/entities/file-tree";
import { playerNameOf, SIDES, sideLabel } from "@/entities/game-session";
import { useGameRecord } from "@/features/game-record";
import { workspacePathLabel } from "@/shared/lib/path";

type Props = { players: { blackName: string; whiteName: string } };

/** 対局者と、対局の棋譜の情報。値がない項目は表示しない。 */
export function GameInfo({ players }: Props) {
  const { record } = useGameRecord();
  const { fileTree } = useFileTree();
  const header = record?.jkf.header ?? {};
  const absPath = record?.absPath ?? null;

  const items: { label: string; value: ReactNode }[] = [
    ...SIDES.map((side) => ({ label: sideLabel(side), value: playerNameOf(players, side) })),
    ...["持ち時間", "開始日時"].map((label) => ({ label, value: header[label] })),
    {
      label: "ファイル",
      value: absPath && (
        <span title={absPath}>{workspacePathLabel(absPath, fileTree?.path ?? null)}</span>
      ),
    },
  ];

  return (
    <dl className="play-view__info">
      {items.map(
        ({ label, value }) =>
          value && (
            <Fragment key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </Fragment>
          ),
      )}
    </dl>
  );
}
