import type { TabType } from "@/shared/lib/router/useURLParams";

export const TABS = [
  { key: "workspace", label: "ワークスペース" },
  { key: "engine", label: "エンジン管理" },
  { key: "display", label: "表示" },
  { key: "keybindings", label: "キーの割り当て" },
] as const satisfies readonly { key: TabType; label: string }[];

export type TabKey = (typeof TABS)[number]["key"];
