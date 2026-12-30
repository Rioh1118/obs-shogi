import { Cpu, Download, Folder, Keyboard, Monitor, type LucideIcon } from "lucide-react";
import type { TabType } from "@/shared/lib/router/useURLParams";

export const TABS = [
  { key: "engine", label: "エンジン", icon: Cpu },
  { key: "display", label: "表示", icon: Monitor },
  { key: "keybindings", label: "キーの割り当て", icon: Keyboard },
  { key: "workspace", label: "ワークスペース", icon: Folder },
  { key: "update", label: "アプリの更新", icon: Download },
] as const satisfies readonly { key: TabType; label: string; icon: LucideIcon }[];

export type TabKey = (typeof TABS)[number]["key"];
