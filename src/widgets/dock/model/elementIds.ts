import type { DockViewType } from "@/shared/lib/router/useURLParams";

export const DOCK_PANEL_ID = "dock-panel";

export const dockTabId = (key: DockViewType) => `dock-tab-${key}`;
