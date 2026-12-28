import { useState } from "react";

import type { FolderFoldsOpen } from "@/features/settings/lib/folderNextAction";

const CLOSED: FolderFoldsOpen = { folder: false, create: false, rules: false };

/** 節の開閉の状態を管理する。`firstRead` が最初に `null` ではなくなった時点の値を初期値にして、その後の変更は反映しない。 */
export function useFolderFolds(firstRead: FolderFoldsOpen | null) {
  const [firstDecided, setFirstDecided] = useState<FolderFoldsOpen | null>(null);
  const [pressed, setPressed] = useState<Partial<FolderFoldsOpen>>({});

  if (firstDecided === null && firstRead !== null) setFirstDecided(firstRead);

  const opens: FolderFoldsOpen = { ...(firstDecided ?? firstRead ?? CLOSED), ...pressed };
  const setOpen = (key: keyof FolderFoldsOpen, open: boolean) =>
    setPressed((prev) => ({ ...prev, [key]: open }));

  return { opens, setOpen };
}
