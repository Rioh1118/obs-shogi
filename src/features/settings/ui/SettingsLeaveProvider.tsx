import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { SettingsLeaveContext } from "@/features/settings/model/settingsLeave";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";

type Pending = { name: string; action: () => void };

export function SettingsLeaveProvider({ children }: { children: ReactNode }) {
  const unsavedRef = useRef<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  const setUnsaved = useCallback((name: string | null) => {
    unsavedRef.current = name;
  }, []);
  const leave = useCallback((action: () => void) => {
    const name = unsavedRef.current;
    if (name === null) action();
    else setPending({ name, action });
  }, []);
  const proceed = ({ action }: Pending) => {
    setPending(null);
    action();
  };
  const value = useMemo(() => ({ setUnsaved, leave }), [setUnsaved, leave]);

  return (
    <SettingsLeaveContext value={value}>
      {children}
      {pending && (
        <ConfirmDialog
          title="変更を保存していません"
          subtitle={`プリセット「${pending.name}」の変更は、続けると失われます。`}
          confirmLabel="保存しないで続ける"
          cancelLabel="編集に戻る"
          onConfirm={() => proceed(pending)}
          onCancel={() => setPending(null)}
        />
      )}
    </SettingsLeaveContext>
  );
}
