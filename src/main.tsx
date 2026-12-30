import "@fontsource/orbitron/latin-700.css";
import "@fontsource/zen-kaku-gothic-antique/latin-700.css";
import "@fontsource/lato/latin-400.css";
import "@fontsource/lato/latin-700.css";

import { createRoot } from "react-dom/client";
import { startApp } from "@/app/boot.tsx";
import { blockDefaultContextMenu } from "@/app/defaultContextMenu.ts";
import { loadOxshogi } from "@/shared/lib/shogi/oxshogi.ts";

blockDefaultContextMenu(window);
void startApp(createRoot(document.getElementById("root")!), loadOxshogi);
