import { BrowserRouter } from "react-router";
import "@/app/styles/global.scss";
import "@/app/App.scss";
import { BootstrapProviders } from "@/app/providers/BootstrapProviders";
import { AppWide } from "@/app/AppWide";
import AppRouter from "@/app/routing/AppRouter";
import UpdaterScreen from "@/features/updater/ui/UpdaterScreen";
import { UpdaterProvider } from "@/entities/updater";
import { AppErrorBoundary, BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";
import { RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { FloatingErrorFallback } from "@/shared/ui/error-fallback/FloatingErrorFallback";
import { RootErrorFallback } from "@/app/RootErrorFallback";

function App() {
  return (
    <div className="app-root">
      <UpdaterProvider>
        <AppErrorBoundary
          label={BOUNDARY_LABELS.root}
          fallback={(view) => (
            <RootErrorFallback
              {...view}
              hint={`「${RETRY_LABEL}」で戻らない場合は、ウィンドウを閉じて開き直してください。保存していない入力は失われます。`}
            />
          )}
        >
          <BootstrapProviders>
            <AppWide />
            <BrowserRouter>
              <AppRouter />
            </BrowserRouter>
          </BootstrapProviders>
        </AppErrorBoundary>

        <AppErrorBoundary
          label={BOUNDARY_LABELS.updater}
          fallback={(view) => (
            <FloatingErrorFallback {...view} hint="更新は次の起動時にもう一度知らせます。" />
          )}
        >
          <UpdaterScreen />
        </AppErrorBoundary>
      </UpdaterProvider>
    </div>
  );
}

export default App;
