export type { DockViewMeta } from "@/entities/dock/model/views";
export { DOCK_VIEWS, dockViewLabel } from "@/entities/dock/model/views";

export {
  moveDockTab,
  knownDockViews,
  resolveDockTabs,
  resolveDockView,
  resolveStartupTab,
  toggleDockTab,
} from "@/entities/dock/lib/tabs";
