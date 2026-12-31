import { useState, type ReactNode } from "react";
import { Navigate, useNavigate } from "react-router";
import { useAppConfig, type AppConfigFailure } from "@/entities/app-config";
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
  const [chooseFailure, setChooseFailure] = useState<AppConfigFailure | null>(null);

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
      <StartScreen
        failure={chooseFailure ?? error}
        onChosen={() => navigate("/app", { replace: true })}
        onChooseFailed={(detail) =>
          setChooseFailure({
            title: "ワークスペースを開けませんでした",
            hint: "別のフォルダを選択するか、フォルダの権限を確認してください。",
            detail,
          })
        }
      />
    </BootFrame>
  );
}

export default BootRoute;
