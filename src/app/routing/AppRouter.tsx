import { Navigate, Route, Routes } from "react-router";
import RuntimeShell from "@/app/routing/RuntimeShell";
import AppLayout from "@/pages/AppLayout";
import BootRoute from "@/pages/BootRoute";
import FileTree from "@/widgets/file-tree/ui/FileTree";

function AppRouter() {
  return (
    <Routes>
      <Route index element={<BootRoute />} />

      <Route element={<RuntimeShell />}>
        {/* `panel/*` は AppLayout のサイドバー枠に入る（`AppLayout` の `Outlet`） */}
        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Navigate replace to="panel/filetree" />} />
          <Route path="panel">
            <Route path="filetree" element={<FileTree />} />
          </Route>
        </Route>
      </Route>
    </Routes>
  );
}

export default AppRouter;
