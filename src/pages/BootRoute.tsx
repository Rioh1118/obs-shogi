import { Navigate, useNavigate } from "react-router";
import { useAppConfig } from "@/entities/app-config";
import BootSplash from "@/widgets/boot-splash/ui/BootSplash";
import StartScreen from "@/pages/StartScreen";

function BootRoute() {
  const { config, isLoading, error } = useAppConfig();
  const navigate = useNavigate();
  const enterWorkspace = () => navigate("/app", { replace: true });

  if (isLoading) return <BootSplash />;
  if (error) return <StartScreen message={error} isError onChosen={enterWorkspace} />;
  if (config?.root_dir) return <Navigate replace to="/app" />;

  return (
    <StartScreen message="あなたの定跡を整理するノートアプリへようこそ" onChosen={enterWorkspace} />
  );
}

export default BootRoute;
