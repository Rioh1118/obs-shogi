import type { ReactNode } from "react";
import { Navigate, useNavigate } from "react-router";
import { useAppConfig } from "@/entities/app-config";
import { Brand } from "@/shared/ui/Brand";
import TitleBar from "@/shared/ui/TitleBar";
import BootSplash from "@/widgets/boot-splash/ui/BootSplash";
import StartScreen from "@/pages/StartScreen";
import "@/pages/BootRoute.scss";

/** 作業画面と同じ位置にタイトルバーを重ねる。 */
function BootFrame({ children }: { children: ReactNode }) {
  return (
    <div className="boot-frame">
      <div className="boot-frame__titlebar">
        <TitleBar>
          <Brand />
        </TitleBar>
      </div>
      {children}
    </div>
  );
}

function BootRoute() {
  const { config, isLoading, error } = useAppConfig();
  const navigate = useNavigate();

  if (isLoading) {
    return (
      <BootFrame>
        <BootSplash />
      </BootFrame>
    );
  }
  if (!error && config?.root_dir) return <Navigate replace to="/app" />;

  return (
    <BootFrame>
      <StartScreen failure={error} onChosen={() => navigate("/app", { replace: true })} />
    </BootFrame>
  );
}

export default BootRoute;
