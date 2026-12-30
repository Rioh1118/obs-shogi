import { createContext, useContext, useEffect } from "react";

type SettingsLeave = {
  /** 保存していないプリセットの名前を設定する。ない場合は `null` */
  setUnsaved: (name: string | null) => void;
  /** 編集の表示を終了する操作を実行する。保存していない入力がある場合は、確認の後に実行する */
  leave: (action: () => void) => void;
};

export const SettingsLeaveContext = createContext<SettingsLeave>({
  setUnsaved: () => {},
  leave: (action) => action(),
});

export function useSettingsLeave(): SettingsLeave["leave"] {
  return useContext(SettingsLeaveContext).leave;
}

/** マウントしている間、保存していない入力があることを、設定の画面に通知する。 */
export function useUnsavedPreset(name: string | null): void {
  const { setUnsaved } = useContext(SettingsLeaveContext);
  useEffect(() => {
    setUnsaved(name);
    return () => setUnsaved(null);
  }, [name, setUnsaved]);
}
