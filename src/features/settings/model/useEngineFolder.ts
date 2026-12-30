import { useState } from "react";
import { flushSync } from "react-dom";

import {
  folderNextAction,
  opensAtFirstRead,
  type FolderAction,
} from "@/features/settings/lib/folderNextAction";
import { useEngineFiles } from "@/features/settings/model/useEngineFiles";
import { useProfileForm } from "@/features/settings/model/useProfileForm";

/**
 * エンジンのタブで、エンジンのフォルダの状態、次に実行する操作、詳細の開閉を管理する。
 *
 * 詳細の開閉の初期値は、最初の読み込みの結果で決定する。その後の読み込みの結果では変更しない。
 */
export function useEngineFolder() {
  const { configLoaded, engineRootPath, scan, contents, actions } = useEngineFiles();
  const hasRoot = engineRootPath.trim().length > 0;
  const next = folderNextAction({ hasRoot, scan, contents });

  const firstRead = opensAtFirstRead({ configLoaded, hasRoot, scan, contents });
  const [firstOpen, setFirstOpen] = useState<boolean | null>(null);
  const [pressedOpen, setOpen] = useState<boolean | null>(null);
  if (firstOpen === null && firstRead !== null) setFirstOpen(firstRead);

  const profileForm = useProfileForm(actions.createProfile, () => flushSync(() => setOpen(true)));

  const run = (action: FolderAction) => {
    switch (action) {
      case "selectRoot":
        return void actions.selectRoot();
      case "rescan":
        return actions.rescan();
      case "createEnginesDir":
        return void actions.createEnginesDir();
      case "openEngineRoot":
        return actions.openEngineRoot();
      case "openEnginesDir":
        return actions.openEnginesDir();
      case "revealNameInput":
        return profileForm.focusInput();
    }
  };

  return {
    configLoaded,
    path: engineRootPath,
    hasRoot,
    scan,
    contents,
    warnings: scan.status === "ready" ? contents.warnings : [],
    actions,
    next,
    run,
    isOpen: pressedOpen ?? firstOpen ?? firstRead ?? false,
    setOpen,
    profileForm,
  };
}

export type EngineFolder = ReturnType<typeof useEngineFolder>;
