import { useState } from "react";
import { Outlet, useLocation } from "react-router";
import { RuntimeProviders } from "@/app/providers/RuntimeProviders";
import { RequireRootDir } from "@/app/routing/guards/RequireRootDir";
import TitleBar from "@/shared/ui/TitleBar";
import { useCommandKey } from "@/entities/keybinding";
import { TitleBarSlotContext } from "@/shared/ui/titleBarSlot";
import { AppErrorBoundary, BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";
import { ErrorFallbackBody, RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";

function WindowFrame() {
  const location = useLocation();
  const [titleBarSlot, setTitleBarSlot] = useState<HTMLElement | null>(null);
  const windowKeys = {
    close: useCommandKey("window.close"),
    minimize: useCommandKey("window.minimize"),
    maximize: useCommandKey("window.zoom"),
  };

  return (
    <>
      <TitleBar slotRef={setTitleBarSlot} keys={windowKeys} />
      <div className="app-content">
        {/* TODO(#511): `RETRY_LABEL` のボタンで復帰しない場合に、ウィンドウを閉じないで復帰する操作を追加する */}
        <AppErrorBoundary
          label={BOUNDARY_LABELS.shell}
          resetKeys={[location.key]}
          fallback={(view) => (
            <ErrorFallbackBody
              {...view}
              hint={`「${RETRY_LABEL}」で戻らない場合は、ウィンドウを閉じて開き直してください。`}
            />
          )}
        >
          <TitleBarSlotContext value={titleBarSlot}>
            <Outlet />
          </TitleBarSlotContext>
        </AppErrorBoundary>
      </div>
    </>
  );
}

export default function RuntimeShell() {
  return (
    <RequireRootDir>
      <RuntimeProviders>
        <WindowFrame />
      </RuntimeProviders>
    </RequireRootDir>
  );
}
