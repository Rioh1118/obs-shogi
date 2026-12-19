import { useState } from "react";

import type { FolderFoldsOpen } from "@/features/settings/lib/folderNextAction";

const CLOSED: FolderFoldsOpen = { folder: false, create: false, rules: false };

/**
 * エンジンのフォルダの3つの節の開閉を持つ。
 *
 * 既定は最初に読み終えたときに1回だけ決め、その後は数が変わっても変えない。数に従わせると、
 * 「もう一度読み込む」のたびに節が閉じて開き、作成が通った瞬間に入力した節が閉じる。
 * 利用者が押した節は、押した側に従う。押していない節は、最初に読み終えたときの既定に従う。
 *
 * @param firstRead 最初に読み終えたときの開閉（`foldsAtFirstRead`）。読み終えるまでは `null`
 */
export function useFolderFolds(firstRead: FolderFoldsOpen | null) {
  const [firstDecided, setFirstDecided] = useState<FolderFoldsOpen | null>(null);
  // 押された節だけを覚える。全部を1つに持つと、読み終える前に1つを押した回に、
  // 押していない節まで閉じたままで決まる
  const [pressed, setPressed] = useState<Partial<FolderFoldsOpen>>({});

  // 描画の中で1回だけ写す。effect で写すと、閉じた形を1回描いてから開き、一覧が跳ねる
  if (firstDecided === null && firstRead !== null) setFirstDecided(firstRead);

  const opens: FolderFoldsOpen = { ...(firstDecided ?? firstRead ?? CLOSED), ...pressed };
  const setOpen = (key: keyof FolderFoldsOpen, open: boolean) =>
    setPressed((prev) => ({ ...prev, [key]: open }));

  return { opens, setOpen };
}
