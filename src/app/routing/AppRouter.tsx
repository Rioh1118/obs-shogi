import { Navigate, Route, Routes } from "react-router";
import RuntimeShell from "./RuntimeShell";
import {
  PendingKeys,
  useKeybindingReceiver,
  useKeybindingsFileLoader,
} from "@/entities/keybinding";
import { CloseGuard, useWindowCommands } from "@/features/app-window";
import { useGuideCommand } from "@/features/settings/model/useGuideCommand";

import AppLayout from "@/pages/AppLayout";
import AppLoading from "@/pages/AppLoading";
import FileTree from "@/widgets/file-tree/ui/FileTree";

function AppRouter() {
  // キーとメニューの項目を受けるのは、すべてのルートとシェルの境界の外。起動の画面でも、作業画面が描けずに
  // 境界が受けている間も、アプリ全体の操作（ウィンドウ、終了、ガイド）とメニューの項目が効く（仕様の「受ける場所」）。
  // 割り当ては `keybindings.json` を読んでから受ける（受けない条件2）
  useKeybindingsFileLoader();
  useKeybindingReceiver();
  useWindowCommands();
  useGuideCommand();

  return (
    <>
      <PendingKeys />
      <CloseGuard />
      <Routes>
        <Route index element={<AppLoading />} />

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
    </>
  );
}

export default AppRouter;
